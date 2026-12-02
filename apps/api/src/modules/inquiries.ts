/** Public-website enquiries: contact form and partnership / business / hospital / hotel interest. Triaged by support staff. */
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { and, count, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db/db';
import { CurrentUser, Perms, Public, type AuthUser } from '../common/auth';
import { ipOf, notFound, paged, parse, zId, zPage, zPhone } from '../common/http';
import { randomCode } from '../common/crypto';
import { audit } from '../core/core';
import { notifyAdmins } from '../core/notify';

const KINDS = ['contact', 'partnership', 'business', 'hospital', 'hotel'] as const;
const STATUSES = ['new', 'in_progress', 'closed'] as const;

@Controller()
export class InquiriesController {
  /** Anyone can submit. Rate-limited; a hidden "website" field catches simple bots without telling them. */
  @Public() @Post('public/inquiries') @HttpCode(201) @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async submit(@Body() body: unknown, @CurrentUser() u?: AuthUser) {
    const d = parse(z.object({
      kind: z.enum(KINDS).default('contact'),
      name: z.string().trim().min(2, 'Enter your name').max(120),
      email: z.string().trim().toLowerCase().email('Enter a valid email address').max(200),
      phone: z.union([zPhone, z.literal('')]).optional().transform((v) => v || undefined),
      organisation: z.string().trim().max(160).optional().transform((v) => v || undefined),
      cityId: z.union([zId, z.literal('')]).optional().transform((v) => v || undefined),
      topic: z.string().trim().min(2).max(120),
      message: z.string().trim().min(10, 'Please write at least 10 characters').max(3000),
      website: z.string().max(200).optional(), // honeypot
    }), body);
    const reference = `INQ-${randomCode(7)}`;
    if (d.website) return { reference }; // bot: acknowledge, store nothing
    if (d.cityId) {
      const [c] = await db.select({ id: schema.cities.id }).from(schema.cities).where(eq(schema.cities.id, d.cityId));
      if (!c) throw notFound('City');
    }
    const [row] = await db.insert(schema.publicInquiries).values({
      reference, kind: d.kind, name: d.name, email: d.email, phone: d.phone, organisation: d.organisation, cityId: d.cityId,
      topic: d.topic, message: d.message, userId: u?.id,
    }).returning({ id: schema.publicInquiries.id, reference: schema.publicInquiries.reference });
    await notifyAdmins('support.handle', { type: 'admin_public_inquiry', title: `New ${d.kind} enquiry`, body: `${reference}: ${d.topic}`, link: '/admin/inquiries' });
    return { reference: row.reference };
  }

  @Perms('support.handle') @Get('admin/inquiries')
  async list(@Query() q: unknown) {
    const d = parse(zPage.extend({ status: z.enum(STATUSES).optional(), kind: z.enum(KINDS).optional() }), q);
    const conds = [d.status ? eq(schema.publicInquiries.status, d.status) : undefined, d.kind ? eq(schema.publicInquiries.kind, d.kind) : undefined].filter(Boolean) as any[];
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db.select({ i: schema.publicInquiries, city: schema.cities.name }).from(schema.publicInquiries)
      .leftJoin(schema.cities, eq(schema.cities.id, schema.publicInquiries.cityId))
      .where(where).orderBy(desc(schema.publicInquiries.createdAt)).limit(d.pageSize).offset((d.page - 1) * d.pageSize);
    const [{ n }] = await db.select({ n: count() }).from(schema.publicInquiries).where(where);
    return paged(rows.map((r) => ({ ...r.i, city: r.city })), n, d.page, d.pageSize);
  }

  @Perms('support.handle') @Patch('admin/inquiries/:id')
  async update(@Param('id') id: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    parse(zId, id);
    const d = parse(z.object({ status: z.enum(STATUSES).optional(), staffNote: z.string().trim().max(2000).optional() }), body);
    const [row] = await db.update(schema.publicInquiries).set({ ...d, assignedTo: u.id, updatedAt: new Date() })
      .where(eq(schema.publicInquiries.id, id)).returning();
    if (!row) throw notFound('Enquiry');
    await audit(u.id, 'inquiry.updated', 'public_inquiry', id, { status: d.status }, ipOf(req));
    return row;
  }
}
