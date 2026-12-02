/** Files, notifications, settings, administrator roles and audit logs. */
import { Body, Controller, Get, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { and, count, desc, eq, gte, ilike, isNull, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db/db';
import { config, demoFeatures } from '../config';
import { CurrentUser, Perms, Public, hasPerm, type AuthUser } from '../common/auth';
import { bad, forbidden, ipOf, notFound, paged, parse, zPage, zPhone } from '../common/http';
import { hashSecret } from '../common/crypto';
import { PLATFORM_PERMISSIONS } from '../common/permissions';
import { SETTING_DEFAULTS, audit, getSettings } from '../core/core';
import { logFileAccess, readFile } from '../core/files';
import { markRead, notify } from '../core/notify';
import { businessesForUser } from './access';

@Controller()
export class SystemController {
  /* ───────── Files ───────── */
  @Public() @Get('files/public/:id')
  async publicFile(@Param('id') id: string, @Res() res: Response) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw notFound('File');
    const f = await readFile(id);
    if (!f || f.meta.visibility !== 'public') throw notFound('File');
    res.setHeader('Content-Type', f.meta.mime);
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(f.bytes);
  }

  /** Private documents: only the owner or explicitly authorised staff; every read is logged. */
  @Get('files/:id')
  async privateFile(@Param('id') id: string, @CurrentUser() u: AuthUser, @Req() req: Request, @Res() res: Response) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw notFound('File');
    const [meta] = await db.select().from(schema.files).where(eq(schema.files.id, id));
    if (!meta) throw notFound('File');
    let allowed = meta.visibility === 'public' || meta.ownerUserId === u.id;
    if (!allowed && meta.purpose.startsWith('member_')) allowed = hasPerm(u, 'members.review');
    if (!allowed && meta.purpose.startsWith('business_')) {
      allowed = hasPerm(u, 'businesses.review');
      if (!allowed) {
        const [doc] = await db.select({ b: schema.businessDocuments.businessId }).from(schema.businessDocuments).where(eq(schema.businessDocuments.fileId, id));
        allowed = !!doc && (await businessesForUser(u.id)).some((b) => b.id === doc.b && b.permissions.includes('settings.manage'));
      }
    }
    if (!allowed && meta.purpose.startsWith('support_')) allowed = hasPerm(u, 'support.handle');
    if (!allowed) {
      await logFileAccess(id, u.id, 'denied', ipOf(req));
      throw forbidden('You are not authorised to view this document');
    }
    const f = await readFile(id);
    if (!f) throw notFound('File');
    await logFileAccess(id, u.id, 'view', ipOf(req));
    res.setHeader('Content-Type', f.meta.mime);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', f.meta.mime === 'application/pdf' ? 'attachment' : 'inline');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self'");
    res.send(f.bytes);
  }

  /* ───────── Notifications ───────── */
  @Get('notifications')
  async notifications(@CurrentUser() u: AuthUser, @Query() q: unknown) {
    const d = parse(zPage.extend({ unread: z.coerce.boolean().optional() }), q);
    const where = d.unread ? and(eq(schema.notifications.userId, u.id), isNull(schema.notifications.readAt)) : eq(schema.notifications.userId, u.id);
    const rows = await db.select().from(schema.notifications).where(where).orderBy(desc(schema.notifications.createdAt)).limit(d.pageSize).offset((d.page - 1) * d.pageSize);
    const [{ n }] = await db.select({ n: count() }).from(schema.notifications).where(where);
    const [{ unread }] = await db.select({ unread: count() }).from(schema.notifications).where(and(eq(schema.notifications.userId, u.id), isNull(schema.notifications.readAt)));
    return { ...paged(rows, n, d.page, d.pageSize), unread };
  }

  @Post('notifications/read')
  async read(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const d = parse(z.object({ ids: z.array(z.string().uuid()).max(200).optional(), all: z.boolean().optional() }), body);
    await markRead(u.id, d.all ? 'all' : d.ids ?? []);
    return { ok: true };
  }

  @Perms('notifications.manage') @Post('admin/notifications/broadcast')
  async broadcast(@CurrentUser() u: AuthUser, @Body() body: unknown, @Req() req: Request) {
    const d = parse(z.object({
      audience: z.enum(['all_members', 'vip_members', 'standard_members', 'business_owners']), cityId: z.string().uuid().optional(),
      title: z.string().trim().min(3).max(120), body: z.string().trim().min(3).max(1000), sms: z.boolean().default(false), email: z.boolean().default(false),
    }), body);
    let ids: string[] = [];
    if (d.audience === 'business_owners') {
      const rows = await db.selectDistinct({ id: schema.businesses.ownerId }).from(schema.businesses)
        .where(d.cityId ? and(eq(schema.businesses.status, 'approved'), eq(schema.businesses.cityId, d.cityId)) : eq(schema.businesses.status, 'approved'));
      ids = rows.map((r) => r.id);
    } else {
      const conds = [eq(schema.memberships.status, 'active')] as any[];
      if (d.audience === 'vip_members') conds.push(eq(schema.memberships.level, 'vip'));
      if (d.audience === 'standard_members') conds.push(eq(schema.memberships.level, 'standard'));
      if (d.cityId) conds.push(eq(schema.memberProfiles.cityId, d.cityId));
      const rows = await db.select({ id: schema.memberships.userId }).from(schema.memberships)
        .innerJoin(schema.memberProfiles, eq(schema.memberProfiles.userId, schema.memberships.userId)).where(and(...conds));
      ids = rows.map((r) => r.id);
    }
    const channels = [...(d.sms ? ['sms' as const] : []), ...(d.email ? ['email' as const] : [])];
    for (const id of ids) await notify(id, { type: 'broadcast', title: d.title, body: d.body, channels });
    await audit(u.id, 'notifications.broadcast', 'notification', null, { audience: d.audience, recipients: ids.length }, ipOf(req));
    return { recipients: ids.length };
  }

  @Perms('notifications.manage') @Get('admin/notifications/deliveries')
  async deliveries() {
    return db.select().from(schema.notificationDeliveries).orderBy(desc(schema.notificationDeliveries.createdAt)).limit(200);
  }

  /* ───────── Settings ───────── */
  @Perms('settings.manage') @Get('admin/settings')
  async settings() {
    return { settings: await getSettings(), defaults: SETTING_DEFAULTS };
  }

  @Perms('settings.manage') @Patch('admin/settings')
  async updateSettings(@CurrentUser() u: AuthUser, @Body() body: unknown, @Req() req: Request) {
    const S = z.object({
      vip_threshold_usd_minor: z.number().int().min(100).optional(),
      vip_approval_policy: z.enum(['auto', 'manual']).optional(),
      vip_validity_policy: z.enum(['permanent', 'annual', 'monthly']).optional(),
      allow_discount_stacking: z.boolean().optional(),
      max_stacked_discount_bps: z.number().int().min(0).max(5000).optional(),
      default_commission_bps: z.number().int().min(0).max(5000).optional(),
      standard_membership_fee_usd_minor: z.number().int().min(0).optional(),
      payment_intent_ttl_minutes: z.number().int().min(2).max(120).optional(),
      bnpl_default_limit_usd_minor: z.number().int().min(0).optional(),
      bnpl_max_limit_usd_minor: z.number().int().min(0).optional(),
      bnpl_repayment_days: z.number().int().min(7).max(90).optional(),
      bnpl_suspend_after_overdue_days: z.number().int().min(1).max(90).optional(),
      bnpl_agreement_version: z.string().min(3).optional(),
      support_email: z.string().email().optional(),
      data_retention_rejected_applications_days: z.number().int().min(30).optional(),
    }).strict();
    const d = parse(S, body);
    for (const [key, value] of Object.entries(d)) {
      await db.insert(schema.systemSettings).values({ key, value: value as any, updatedBy: u.id })
        .onConflictDoUpdate({ target: schema.systemSettings.key, set: { value: value as any, updatedBy: u.id, updatedAt: new Date() } });
    }
    await audit(u.id, 'settings.updated', 'settings', null, d, ipOf(req));
    return getSettings();
  }

  /* ───────── Roles & administrators ───────── */
  @Perms('roles.manage') @Get('admin/roles')
  async roles() {
    const roles = await db.select().from(schema.roles);
    const rp = await db.select().from(schema.rolePermissions);
    const admins = await db.select({ userId: schema.userRoles.userId, roleId: schema.userRoles.roleId, fullName: schema.users.fullName, email: schema.users.email, status: schema.users.status })
      .from(schema.userRoles).innerJoin(schema.users, eq(schema.users.id, schema.userRoles.userId));
    return {
      permissions: PLATFORM_PERMISSIONS,
      roles: roles.map((r) => ({ ...r, permissions: rp.filter((x) => x.roleId === r.id).map((x) => x.permissionCode) })),
      admins,
    };
  }

  @Perms('roles.manage') @Post('admin/roles')
  async createRole(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const d = parse(z.object({ code: z.string().regex(/^[a-z_]{3,40}$/), name: z.string().min(3), description: z.string().optional(), permissions: z.array(z.string()) }), body);
    const bad_ = d.permissions.filter((p) => !(p in PLATFORM_PERMISSIONS));
    if (bad_.length) throw bad(`Unknown permissions: ${bad_.join(', ')}`);
    const role = await db.transaction(async (tx) => {
      const [r] = await tx.insert(schema.roles).values({ code: d.code, name: d.name, description: d.description }).returning();
      if (d.permissions.length) await tx.insert(schema.rolePermissions).values(d.permissions.map((p) => ({ roleId: r.id, permissionCode: p })));
      return r;
    });
    await audit(u.id, 'role.created', 'role', role.id, d);
    return role;
  }

  @Perms('roles.manage') @Patch('admin/roles/:id')
  async updateRole(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const d = parse(z.object({ permissions: z.array(z.string()) }), body);
    const [r] = await db.select().from(schema.roles).where(eq(schema.roles.id, id));
    if (!r) throw notFound('Role');
    if (r.code === 'super_admin') throw bad('The Super Administrator role always holds every permission');
    await db.transaction(async (tx) => {
      await tx.delete(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, id));
      const valid = d.permissions.filter((p) => p in PLATFORM_PERMISSIONS);
      if (valid.length) await tx.insert(schema.rolePermissions).values(valid.map((p) => ({ roleId: id, permissionCode: p })));
    });
    await audit(u.id, 'role.updated', 'role', id, d);
    return { ok: true };
  }

  @Perms('roles.manage') @Post('admin/administrators')
  async createAdmin(@CurrentUser() u: AuthUser, @Body() body: unknown, @Req() req: Request) {
    const d = parse(z.object({ fullName: z.string().min(3), email: z.string().email().toLowerCase(), phone: zPhone, temporaryPassword: z.string().min(10), roleIds: z.array(z.string().uuid()).min(1) }), body);
    const user = await db.transaction(async (tx) => {
      const [usr] = await tx.insert(schema.users).values({ fullName: d.fullName, email: d.email, phone: d.phone, passwordHash: await hashSecret(d.temporaryPassword), accountType: 'admin', emailVerifiedAt: new Date() }).returning();
      await tx.insert(schema.userRoles).values(d.roleIds.map((roleId) => ({ userId: usr.id, roleId })));
      return usr;
    });
    await audit(u.id, 'admin.created', 'user', user.id, { roles: d.roleIds }, ipOf(req));
    return { id: user.id };
  }

  @Perms('roles.manage') @Post('admin/administrators/:userId/roles')
  async setAdminRoles(@CurrentUser() u: AuthUser, @Param('userId') userId: string, @Body() body: unknown, @Req() req: Request) {
    const d = parse(z.object({ roleIds: z.array(z.string().uuid()), status: z.enum(['active', 'suspended']).optional() }), body);
    if (userId === u.id) throw forbidden('You cannot change your own roles');
    await db.transaction(async (tx) => {
      await tx.delete(schema.userRoles).where(eq(schema.userRoles.userId, userId));
      if (d.roleIds.length) await tx.insert(schema.userRoles).values(d.roleIds.map((roleId) => ({ userId, roleId })));
      if (d.status) await tx.update(schema.users).set({ status: d.status }).where(eq(schema.users.id, userId));
    });
    await audit(u.id, 'admin.roles_changed', 'user', userId, d, ipOf(req));
    return { ok: true };
  }

  /* ───────── Audit logs ───────── */
  @Perms('audit.view') @Get('admin/audit-logs')
  async auditLogs(@Query() q: unknown) {
    const d = parse(zPage.extend({ entityType: z.string().optional(), entityId: z.string().optional(), action: z.string().optional(), actorId: z.string().uuid().optional(), from: z.string().optional(), to: z.string().optional() }), q);
    const conds = [] as any[];
    if (d.entityType) conds.push(eq(schema.auditLogs.entityType, d.entityType));
    if (d.entityId) conds.push(eq(schema.auditLogs.entityId, d.entityId));
    if (d.action) conds.push(ilike(schema.auditLogs.action, `%${d.action}%`));
    if (d.actorId) conds.push(eq(schema.auditLogs.actorId, d.actorId));
    if (d.from) conds.push(gte(schema.auditLogs.createdAt, new Date(d.from)));
    if (d.to) conds.push(lte(schema.auditLogs.createdAt, new Date(d.to)));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db.select({ log: schema.auditLogs, actor: schema.users.fullName }).from(schema.auditLogs)
      .leftJoin(schema.users, eq(schema.users.id, schema.auditLogs.actorId)).where(where).orderBy(desc(schema.auditLogs.id)).limit(d.pageSize).offset((d.page - 1) * d.pageSize);
    const [{ n }] = await db.select({ n: count() }).from(schema.auditLogs).where(where);
    return paged(rows.map((r) => ({ ...r.log, actor: r.actor })), n, d.page, d.pageSize);
  }

  @Perms('audit.view') @Get('admin/file-access-logs')
  async fileAccess() {
    return db.select({ log: schema.fileAccessLogs, user: schema.users.fullName, purpose: schema.files.purpose }).from(schema.fileAccessLogs)
      .leftJoin(schema.users, eq(schema.users.id, schema.fileAccessLogs.userId)).innerJoin(schema.files, eq(schema.files.id, schema.fileAccessLogs.fileId))
      .orderBy(desc(schema.fileAccessLogs.createdAt)).limit(200);
  }

  @Public() @Get('health')
  async health() {
    await db.execute(sql`select 1`);
    return { status: 'ok', time: new Date().toISOString(), demo: demoFeatures, paymentMode: config.PAYMENT_MODE };
  }
}
