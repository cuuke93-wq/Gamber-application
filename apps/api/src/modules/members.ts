/** Member applications, identity verification, membership cards. */
import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { and, count, desc, eq, ilike, or } from 'drizzle-orm';
import { z } from 'zod';
import QRCode from 'qrcode';
import { db, schema } from '../db/db';
import { CurrentUser, Perms, hasPerm, type AuthUser } from '../common/auth';
import { bad, forbidden, ipOf, notFound, paged, parse, zDate, zPage, zPhone } from '../common/http';
import { decrypt, encrypt, hmac, sign, verifySignature } from '../common/crypto';
import { audit, convertToUsd, nextSequence } from '../core/core';
import { storeFile, type UploadedFile as UF } from '../core/files';
import { notify, notifyAdmins } from '../core/notify';
import { assertBusinessAccess, businessesForUser } from './access';

const EDITABLE = ['draft', 'info_required'] as const;
const upload = FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } });

const ApplicationSchema = z.object({
  personal: z.object({
    fullName: z.string().trim().min(3).max(120),
    gender: z.enum(['female', 'male', 'prefer_not_to_say']).optional(),
    dateOfBirth: zDate.optional(),
  }).optional(),
  location: z.object({
    countryId: z.string().uuid(), cityId: z.string().uuid(),
    district: z.string().trim().min(2).max(100), neighborhood: z.string().trim().min(2).max(100), address: z.string().trim().min(3).max(300),
  }).optional(),
  identification: z.object({
    idType: z.enum(['passport', 'national_id']), idNumber: z.string().trim().min(5).max(40).regex(/^[A-Za-z0-9-]+$/), idExpiry: zDate.optional(),
  }).optional(),
  employment: z.object({
    employerName: z.string().trim().min(2).max(150), employerAddress: z.string().trim().min(3).max(300), employerPhone: zPhone,
    position: z.string().trim().min(2).max(100), monthlySalary: z.coerce.number().nonnegative().max(10_000_000), salaryCurrency: z.enum(['USD', 'SOS', 'KES']),
  }).optional(),
  guarantor: z.object({
    fullName: z.string().trim().min(3).max(120), phone: zPhone, relationship: z.string().trim().min(2).max(60),
    address: z.string().trim().min(3).max(300), consent: z.literal(true, { message: 'Guarantor consent is required' }),
  }).optional(),
});

const mask = (v: string | null) => (v ? `${'•'.repeat(Math.max(0, v.length - 4))}${v.slice(-4)}` : null);

export function cardPayload(memberNumber: string, serial: number) {
  const data = `M|${memberNumber}|${serial}`;
  return `GAMBER:M:${memberNumber}:${serial}:${sign(data)}`;
}

async function loadApplication(userId: string, reveal: boolean) {
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  if (!u) throw notFound('Member');
  const [p] = await db.select().from(schema.memberProfiles).where(eq(schema.memberProfiles.userId, userId));
  if (!p) throw notFound('Member application');
  const [s] = await db.select().from(schema.memberSensitive).where(eq(schema.memberSensitive.userId, userId));
  const [g] = await db.select().from(schema.guarantors).where(eq(schema.guarantors.userId, userId));
  const docs = await db.select({ d: schema.memberDocuments, f: schema.files }).from(schema.memberDocuments)
    .innerJoin(schema.files, eq(schema.files.id, schema.memberDocuments.fileId)).where(eq(schema.memberDocuments.userId, userId));
  const [m] = await db.select().from(schema.memberships).where(eq(schema.memberships.userId, userId));
  const show = (v: string | null) => (reveal ? decrypt(v) : mask(decrypt(v)));
  return {
    userId, status: p.applicationStatus, memberNumber: p.memberNumber, reviewNote: p.reviewNote, submittedAt: p.submittedAt, reviewedAt: p.reviewedAt,
    personal: { fullName: u.fullName, email: u.email, phone: u.phone, gender: p.gender, dateOfBirth: p.dateOfBirth, photoFileId: p.photoFileId, emailVerified: !!u.emailVerifiedAt, phoneVerified: !!u.phoneVerifiedAt },
    location: { countryId: p.countryId, cityId: p.cityId, district: p.district, neighborhood: p.neighborhood, address: p.address },
    identification: s ? { idType: s.idType, idNumber: show(s.idNumberEnc), idExpiry: s.idExpiry } : null,
    employment: s?.employerNameEnc ? {
      employerName: decrypt(s.employerNameEnc), employerAddress: reveal ? decrypt(s.employerAddressEnc) : '(hidden)', employerPhone: show(s.employerPhoneEnc),
      position: decrypt(s.positionEnc), monthlySalary: reveal ? decrypt(s.monthlySalaryEnc) : '(hidden)', salaryCurrency: s.salaryCurrency,
    } : null,
    guarantor: g ? { fullName: decrypt(g.fullNameEnc), phone: show(g.phoneEnc), relationship: g.relationship, address: reveal ? decrypt(g.addressEnc) : '(hidden)', consentGivenAt: g.consentGivenAt, verifiedAt: g.verifiedAt } : null,
    documents: docs.map(({ d, f }) => ({ id: d.id, docType: d.docType, fileId: f.id, mime: f.mime, size: f.size, createdAt: d.createdAt })),
    membership: m ?? null,
  };
}

function completeness(app: Awaited<ReturnType<typeof loadApplication>>) {
  const missing: string[] = [];
  if (!app.personal.photoFileId) missing.push('Profile photograph');
  if (!app.location.cityId || !app.location.address) missing.push('Location and residential address');
  if (!app.identification?.idNumber) missing.push('Passport or National ID number');
  if (!app.documents.some((d) => ['id_front', 'passport'].includes(d.docType))) missing.push('Identity document upload');
  if (!app.employment) missing.push('Employment information');
  if (!app.guarantor?.consentGivenAt) missing.push('Financial guarantor with consent');
  if (!app.personal.emailVerified && !app.personal.phoneVerified) missing.push('Verify your email or phone number');
  return missing;
}

@Controller()
export class MembersController {
  /* ───────── Member self-service ───────── */
  @Get('members/application')
  async myApplication(@CurrentUser() u: AuthUser) {
    const app = await loadApplication(u.id, false);
    return { ...app, missing: completeness(app) };
  }

  @Put('members/application')
  async saveApplication(@CurrentUser() u: AuthUser, @Body() body: unknown, @Req() req: Request) {
    const d = parse(ApplicationSchema, body);
    const [p] = await db.select().from(schema.memberProfiles).where(eq(schema.memberProfiles.userId, u.id));
    if (!p) throw forbidden('Only member accounts have membership applications');
    if (!EDITABLE.includes(p.applicationStatus as any)) throw bad('Your application can no longer be edited');
    await db.transaction(async (tx) => {
      if (d.personal) {
        await tx.update(schema.users).set({ fullName: d.personal.fullName }).where(eq(schema.users.id, u.id));
        await tx.update(schema.memberProfiles).set({ gender: d.personal.gender ?? null, dateOfBirth: d.personal.dateOfBirth ?? null, updatedAt: new Date() }).where(eq(schema.memberProfiles.userId, u.id));
      }
      if (d.location) {
        const [city] = await tx.select().from(schema.cities).where(eq(schema.cities.id, d.location.cityId));
        if (!city || city.countryId !== d.location.countryId) throw bad('City does not belong to the selected country');
        await tx.update(schema.memberProfiles).set({ ...d.location, updatedAt: new Date() }).where(eq(schema.memberProfiles.userId, u.id));
      }
      const sens: Partial<typeof schema.memberSensitive.$inferInsert> = {};
      if (d.identification) {
        const h = hmac(`id|${d.identification.idType}|${d.identification.idNumber.toUpperCase()}`);
        const [dup] = await tx.select({ userId: schema.memberSensitive.userId }).from(schema.memberSensitive).where(eq(schema.memberSensitive.idNumberHash, h));
        if (dup && dup.userId !== u.id) throw bad('This identity document is already registered to another account');
        Object.assign(sens, { idType: d.identification.idType, idNumberEnc: encrypt(d.identification.idNumber.toUpperCase()), idNumberHash: h, idExpiry: d.identification.idExpiry ?? null });
        if (d.identification.idExpiry && d.identification.idExpiry < new Date().toISOString().slice(0, 10)) throw bad('The identity document has expired');
      }
      if (d.employment) {
        Object.assign(sens, {
          employerNameEnc: encrypt(d.employment.employerName), employerAddressEnc: encrypt(d.employment.employerAddress), employerPhoneEnc: encrypt(d.employment.employerPhone),
          positionEnc: encrypt(d.employment.position), monthlySalaryEnc: encrypt(String(d.employment.monthlySalary)), salaryCurrency: d.employment.salaryCurrency,
        });
      }
      if (Object.keys(sens).length) {
        await tx.insert(schema.memberSensitive).values({ userId: u.id, ...sens }).onConflictDoUpdate({ target: schema.memberSensitive.userId, set: { ...sens, updatedAt: new Date() } });
      }
      if (d.guarantor) {
        const g = { fullNameEnc: encrypt(d.guarantor.fullName)!, phoneEnc: encrypt(d.guarantor.phone)!, relationship: d.guarantor.relationship, addressEnc: encrypt(d.guarantor.address)!, consentGivenAt: new Date() };
        await tx.insert(schema.guarantors).values({ userId: u.id, ...g }).onConflictDoUpdate({ target: schema.guarantors.userId, set: g });
      }
    });
    await audit(u.id, 'member.application_saved', 'member', u.id, { sections: Object.keys(d) }, ipOf(req));
    return this.myApplication(u);
  }

  @Post('members/application/documents') @UseInterceptors(upload)
  async uploadDocument(@CurrentUser() u: AuthUser, @UploadedFile() file: UF, @Body() body: unknown, @Req() req: Request) {
    const d = parse(z.object({ docType: z.enum(['photo', 'id_front', 'id_back', 'passport', 'other']) }), body);
    const [p] = await db.select().from(schema.memberProfiles).where(eq(schema.memberProfiles.userId, u.id));
    if (!p || !EDITABLE.includes(p.applicationStatus as any)) throw bad('Documents can only be added while the application is editable');
    const stored = await storeFile(file, { ownerUserId: u.id, visibility: 'private', purpose: `member_${d.docType}`, allowPdf: d.docType !== 'photo' });
    if (d.docType === 'photo') await db.update(schema.memberProfiles).set({ photoFileId: stored.id }).where(eq(schema.memberProfiles.userId, u.id));
    else await db.insert(schema.memberDocuments).values({ userId: u.id, docType: d.docType, fileId: stored.id });
    await audit(u.id, 'member.document_uploaded', 'member', u.id, { docType: d.docType, fileId: stored.id }, ipOf(req));
    return { fileId: stored.id, docType: d.docType };
  }

  @Delete('members/application/documents/:id')
  async deleteDocument(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const [p] = await db.select().from(schema.memberProfiles).where(eq(schema.memberProfiles.userId, u.id));
    if (!p || !EDITABLE.includes(p.applicationStatus as any)) throw bad('Application is not editable');
    await db.delete(schema.memberDocuments).where(and(eq(schema.memberDocuments.id, id), eq(schema.memberDocuments.userId, u.id)));
    return { ok: true };
  }

  @Post('members/application/submit')
  async submit(@CurrentUser() u: AuthUser, @Req() req: Request) {
    const app = await loadApplication(u.id, false);
    if (!EDITABLE.includes(app.status as any)) throw bad('Application already submitted');
    const missing = completeness(app);
    if (missing.length) throw bad(`Please complete: ${missing.join(', ')}`);
    await db.update(schema.memberProfiles).set({ applicationStatus: 'pending_review', submittedAt: new Date(), updatedAt: new Date() }).where(eq(schema.memberProfiles.userId, u.id));
    await audit(u.id, 'member.application_submitted', 'member', u.id, {}, ipOf(req));
    await notify(u.id, { type: 'registration_received', title: 'Application received', body: 'Thank you. Your GAMBER membership application is pending verification. We will notify you once it has been reviewed.', link: '/member', channels: ['email', 'sms'] });
    await notifyAdmins('members.review', { type: 'admin_new_member_application', title: 'New member application', body: `${app.personal.fullName} submitted a membership application.`, link: `/admin/members/${u.id}` });
    return { status: 'pending_review' };
  }

  @Get('members/card')
  async card(@CurrentUser() u: AuthUser) {
    const [row] = await db.select({ m: schema.memberships, p: schema.memberProfiles, u: schema.users, c: schema.cities })
      .from(schema.memberships).innerJoin(schema.memberProfiles, eq(schema.memberProfiles.userId, schema.memberships.userId))
      .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId)).leftJoin(schema.cities, eq(schema.cities.id, schema.memberProfiles.cityId))
      .where(eq(schema.memberships.userId, u.id));
    if (!row || !row.p.memberNumber) throw notFound('Membership card');
    const payload = cardPayload(row.p.memberNumber, row.m.cardSerial);
    return {
      memberNumber: row.p.memberNumber, fullName: row.u.fullName, level: row.m.level, status: row.m.status,
      issuedAt: row.m.issuedAt, vipSince: row.m.vipSince, expiresAt: row.m.expiresAt, photoFileId: row.p.photoFileId, city: row.c?.name ?? null,
      qr: { payload, svg: await QRCode.toString(payload, { type: 'svg', margin: 1, color: { dark: '#1F1A16', light: '#FFFFFF' } }) },
    };
  }

  /** Businesses verify a presented card. Requires staff access so that only real merchants can look members up. */
  @Post('cards/verify')
  async verifyCard(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const d = parse(z.object({ payload: z.string().max(200), businessId: z.string().uuid().optional() }), body);
    if (d.businessId) await assertBusinessAccess(u, d.businessId, 'pos.charge');
    else if (!(await businessesForUser(u.id)).length && !hasPerm(u, 'members.review')) throw forbidden('Only businesses can verify cards');
    const m = /^GAMBER:M:([A-Z0-9-]+):(\d+):([A-Za-z0-9_-]+)$/.exec(d.payload.trim());
    if (!m || !verifySignature(`M|${m[1]}|${m[2]}`, m[3])) return { valid: false, reason: 'Card signature is invalid' };
    const [row] = await db.select({ m: schema.memberships, p: schema.memberProfiles, u: schema.users }).from(schema.memberProfiles)
      .innerJoin(schema.memberships, eq(schema.memberships.userId, schema.memberProfiles.userId)).innerJoin(schema.users, eq(schema.users.id, schema.memberProfiles.userId))
      .where(eq(schema.memberProfiles.memberNumber, m[1]));
    if (!row) return { valid: false, reason: 'Unknown member' };
    if (row.m.cardSerial !== Number(m[2])) return { valid: false, reason: 'This card has been replaced' };
    const active = row.m.status === 'active' && row.p.applicationStatus === 'approved';
    return { valid: active, reason: active ? null : `Membership is ${row.m.status}`, memberNumber: m[1], fullName: row.u.fullName, level: row.m.level, status: row.m.status, expiresAt: row.m.expiresAt };
  }

  /* ───────── Administration: verification ───────── */
  @Perms('members.review') @Get('admin/members')
  async list(@Query() q: unknown) {
    const d = parse(zPage.extend({ status: z.string().optional(), level: z.enum(['standard', 'vip']).optional(), search: z.string().optional() }), q);
    const conds = [] as any[];
    if (d.status) conds.push(eq(schema.memberProfiles.applicationStatus, d.status as any));
    if (d.level) conds.push(eq(schema.memberships.level, d.level));
    if (d.search) conds.push(or(ilike(schema.users.fullName, `%${d.search}%`), ilike(schema.users.email, `%${d.search}%`), ilike(schema.memberProfiles.memberNumber, `%${d.search}%`), ilike(schema.users.phone, `%${d.search}%`)));
    const where = conds.length ? and(...conds) : undefined;
    const base = db.select({
      userId: schema.users.id, fullName: schema.users.fullName, email: schema.users.email, phone: schema.users.phone, userStatus: schema.users.status,
      status: schema.memberProfiles.applicationStatus, memberNumber: schema.memberProfiles.memberNumber, submittedAt: schema.memberProfiles.submittedAt,
      createdAt: schema.memberProfiles.createdAt, city: schema.cities.name, level: schema.memberships.level, membershipStatus: schema.memberships.status,
    }).from(schema.memberProfiles).innerJoin(schema.users, eq(schema.users.id, schema.memberProfiles.userId))
      .leftJoin(schema.cities, eq(schema.cities.id, schema.memberProfiles.cityId)).leftJoin(schema.memberships, eq(schema.memberships.userId, schema.memberProfiles.userId));
    const rows = await base.where(where).orderBy(desc(schema.memberProfiles.submittedAt), desc(schema.memberProfiles.createdAt)).limit(d.pageSize).offset((d.page - 1) * d.pageSize);
    const [{ n }] = await db.select({ n: count() }).from(schema.memberProfiles).innerJoin(schema.users, eq(schema.users.id, schema.memberProfiles.userId))
      .leftJoin(schema.memberships, eq(schema.memberships.userId, schema.memberProfiles.userId)).where(where);
    return paged(rows, n, d.page, d.pageSize);
  }

  @Perms('members.review') @Get('admin/members/:id')
  async detail(@Param('id') id: string, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const reveal = hasPerm(u, 'members.view_sensitive');
    const app = await loadApplication(id, reveal);
    if (reveal) await audit(u.id, 'member.sensitive_viewed', 'member', id, {}, ipOf(req));
    const history = await db.select().from(schema.membershipHistory).where(eq(schema.membershipHistory.userId, id)).orderBy(desc(schema.membershipHistory.createdAt));
    const purchases = await db.select({
      reference: schema.paymentIntents.reference, kind: schema.paymentIntents.kind, finalMinor: schema.paymentIntents.finalMinor, currency: schema.paymentIntents.currency,
      status: schema.paymentIntents.status, paidAt: schema.paymentIntents.paidAt, business: schema.businesses.name,
    }).from(schema.paymentIntents).leftJoin(schema.businesses, eq(schema.businesses.id, schema.paymentIntents.businessId))
      .where(eq(schema.paymentIntents.payerUserId, id)).orderBy(desc(schema.paymentIntents.createdAt)).limit(50);
    return { ...app, revealed: reveal, missing: completeness(app), history, purchases };
  }

  @Perms('members.review') @Post('admin/members/:id/decision')
  async decide(@Param('id') id: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const d = parse(z.object({ decision: z.enum(['approve', 'reject', 'request_info']), note: z.string().trim().max(1000).optional() }), body);
    if (d.decision !== 'approve' && !d.note) throw bad('A note explaining the decision is required');
    const result = await db.transaction(async (tx) => {
      const [p] = await tx.select().from(schema.memberProfiles).where(eq(schema.memberProfiles.userId, id)).for('update');
      if (!p) throw notFound('Member application');
      if (!['submitted', 'pending_review'].includes(p.applicationStatus)) throw bad(`Application is ${p.applicationStatus}; only pending applications can be decided`);
      if (id === u.id) throw forbidden('You cannot review your own application');
      if (d.decision === 'approve') {
        const [city] = await tx.select().from(schema.cities).where(eq(schema.cities.id, p.cityId!));
        const seq = await nextSequence(`member_${city.code.toLowerCase()}`, tx);
        const memberNumber = `G${city.code}-${String(seq).padStart(4, '0')}`;
        await tx.update(schema.memberProfiles).set({ applicationStatus: 'approved', memberNumber, reviewedAt: new Date(), reviewedBy: u.id, reviewNote: d.note ?? null }).where(eq(schema.memberProfiles.userId, id));
        await tx.insert(schema.memberships).values({ userId: id, level: 'standard', status: 'active' }).onConflictDoUpdate({ target: schema.memberships.userId, set: { status: 'active', level: 'standard' } });
        await tx.insert(schema.membershipHistory).values({ userId: id, fromLevel: null, toLevel: 'standard', reason: 'Application approved', actorId: u.id });
        return { status: 'approved', memberNumber };
      }
      const status = d.decision === 'reject' ? 'rejected' : 'info_required';
      await tx.update(schema.memberProfiles).set({ applicationStatus: status, reviewedAt: new Date(), reviewedBy: u.id, reviewNote: d.note }).where(eq(schema.memberProfiles.userId, id));
      return { status };
    });
    await audit(u.id, `member.application_${result.status}`, 'member', id, { note: d.note }, ipOf(req));
    const msgs: Record<string, [string, string]> = {
      approved: ['Welcome to GAMBER', `Your membership is approved. Member ID: ${'memberNumber' in result ? result.memberNumber : ''}. Your digital card is ready.`],
      rejected: ['Application not approved', `Your membership application was not approved. Reason: ${d.note}`],
      info_required: ['More information needed', `Please update your application: ${d.note}`],
    };
    const [title, text] = msgs[result.status];
    await notify(id, { type: `verification_${result.status}`, title, body: text, link: result.status === 'approved' ? '/member/card' : '/member/application', channels: ['email', 'sms'] });
    return result;
  }

  @Perms('members.manage') @Post('admin/members/:id/status')
  async setStatus(@Param('id') id: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const d = parse(z.object({ action: z.enum(['suspend', 'reactivate']), reason: z.string().trim().min(3).max(500) }), body);
    await db.transaction(async (tx) => {
      const [m] = await tx.select().from(schema.memberships).where(eq(schema.memberships.userId, id));
      if (!m) throw notFound('Membership');
      await tx.update(schema.memberships).set({ status: d.action === 'suspend' ? 'suspended' : 'active', updatedAt: new Date() }).where(eq(schema.memberships.userId, id));
      await tx.update(schema.memberProfiles).set({ applicationStatus: d.action === 'suspend' ? 'suspended' : 'approved' }).where(eq(schema.memberProfiles.userId, id));
      await tx.insert(schema.membershipHistory).values({ userId: id, fromLevel: m.level, toLevel: m.level, reason: `${d.action === 'suspend' ? 'Suspended' : 'Reactivated'}: ${d.reason}`, actorId: u.id });
    });
    await audit(u.id, `member.${d.action}`, 'member', id, { reason: d.reason }, ipOf(req));
    await notify(id, { type: `membership_${d.action}`, title: d.action === 'suspend' ? 'Membership suspended' : 'Membership reactivated', body: d.reason });
    return { ok: true };
  }

  @Perms('members.review') @Post('admin/members/:id/guarantor/verify')
  async verifyGuarantor(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    await db.update(schema.guarantors).set({ verifiedAt: new Date() }).where(eq(schema.guarantors.userId, id));
    await audit(u.id, 'member.guarantor_verified', 'member', id);
    return { ok: true };
  }
}

export { loadApplication };
// Used by other modules for USD conversions of salaries (BNPL assessment).
export async function memberSalaryUsdMinor(userId: string) {
  const [s] = await db.select().from(schema.memberSensitive).where(eq(schema.memberSensitive.userId, userId));
  if (!s?.monthlySalaryEnc || !s.salaryCurrency) return 0;
  const minor = Math.round(Number(decrypt(s.monthlySalaryEnc)) * 100);
  return (await convertToUsd(minor, s.salaryCurrency)).usdMinor;
}
