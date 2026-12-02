/** Super Admin overview, operational monitoring, customer support and manual job runs. */
import { Body, Controller, Get, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db/db';
import { CurrentUser, Perms, hasPerm, type AuthUser } from '../common/auth';
import { forbidden, notFound, parse } from '../common/http';
import { randomCode } from '../common/crypto';
import { audit } from '../core/core';
import { storeFile, type UploadedFile as UF } from '../core/files';
import { notify, notifyAdmins } from '../core/notify';
import { jobNames, runJob } from './jobs';

const upload = FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } });

@Controller()
export class AdminController {
  @Perms('reports.view') @Get('admin/dashboard')
  async dashboard() {
    const r = await db.execute(sql`
      select
        (select count(*) from member_profiles)::int as total_members,
        (select count(*) from memberships where level = 'standard' and status = 'active')::int as standard_members,
        (select count(*) from memberships where level = 'vip' and status = 'active')::int as vip_members,
        (select count(*) from member_profiles where application_status in ('submitted','pending_review'))::int as pending_applications,
        (select count(*) from businesses)::int as total_businesses,
        (select count(*) from businesses where status = 'approved')::int as approved_businesses,
        (select count(*) from businesses where status in ('pending','under_review'))::int as pending_businesses,
        (select count(*) from payment_intents where status in ('succeeded','partially_refunded','refunded'))::int as total_transactions,
        (select coalesce(sum(amount_usd_minor),0) from payment_intents where status in ('succeeded','partially_refunded','refunded') and kind in ('order','qr','hotel','appointment','service'))::bigint as total_sales_usd_minor,
        (select coalesce(sum(case when l.credit_minor > 0 then l.usd_minor else -l.usd_minor end),0) from ledger_lines l join ledger_accounts a on a.id = l.account_id where a.type = 'revenue')::bigint as platform_revenue_usd_minor,
        (select coalesce(sum(amount_usd_minor - repaid_usd_minor),0) from bnpl_transactions where type = 'purchase' and status in ('open','overdue'))::bigint as bnpl_outstanding_usd_minor,
        (select count(*) from appointments)::int as hospital_appointments,
        (select count(*) from appointments where appointment_date = current_date and status <> 'cancelled')::int as appointments_today,
        (select count(*) from reservations where status <> 'cancelled')::int as hotel_bookings,
        (select count(*) from support_tickets where status in ('open','in_progress'))::int as open_tickets,
        (select count(*) from refunds where status = 'requested')::int as pending_refunds,
        (select count(*) from vip_qualifications where status = 'eligible')::int as pending_vip,
        (select count(*) from bnpl_applications where status = 'submitted')::int as pending_bnpl,
        (select count(*) from ad_campaigns where status = 'pending_approval')::int as pending_ads,
        (select count(*) from settlements where status in ('draft','approved'))::int as open_settlements`);
    const trend = await db.execute(sql`
      select to_char(d, 'YYYY-MM-DD') as day,
        (select count(*) from payment_intents where status in ('succeeded','partially_refunded','refunded') and paid_at >= d and paid_at < d + interval '1 day')::int as transactions,
        (select coalesce(sum(amount_usd_minor),0) from payment_intents where status in ('succeeded','partially_refunded','refunded') and kind in ('order','qr','hotel','appointment','service') and paid_at >= d and paid_at < d + interval '1 day')::bigint as sales_usd_minor,
        (select count(*) from member_profiles where created_at >= d and created_at < d + interval '1 day')::int as signups
      from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') d`);
    const byCity = await db.execute(sql`
      select c.name as city, (select count(*) from member_profiles mp where mp.city_id = c.id and mp.application_status = 'approved')::int as members,
        (select count(*) from businesses b where b.city_id = c.id and b.status = 'approved')::int as businesses from cities c order by c.name`);
    return { ...r.rows[0], trend: trend.rows, byCity: byCity.rows };
  }

  @Perms('hospitals.monitor') @Get('admin/hospitals')
  async hospitals() {
    const r = await db.execute(sql`
      select b.id, b.name, b.status, c.name as city, b.display_token,
        (select count(*) from doctors d where d.business_id = b.id)::int as doctors,
        (select count(*) from appointments a where a.business_id = b.id and a.appointment_date = current_date and a.status <> 'cancelled')::int as today,
        (select count(*) from queue_tickets q where q.business_id = b.id and q.session_date = current_date and q.status in ('waiting','arrived'))::int as waiting,
        (select count(*) from queue_tickets q where q.business_id = b.id and q.session_date = current_date and q.status = 'completed')::int as completed,
        (select count(*) from appointments a where a.business_id = b.id and a.status = 'no_show' and a.appointment_date > current_date - 30)::int as no_shows_30d
      from businesses b join cities c on c.id = b.city_id where b.kind = 'hospital' order by b.name`);
    return r.rows;
  }

  @Perms('hotels.monitor') @Get('admin/hotels')
  async hotels() {
    const r = await db.execute(sql`
      select b.id, b.name, b.status, c.name as city,
        (select count(*) from rooms r where r.business_id = b.id)::int as rooms,
        (select count(*) from reservations x where x.business_id = b.id and x.status in ('confirmed','checked_in') and x.check_in <= current_date and x.check_out > current_date)::int as occupied_tonight,
        (select count(*) from reservations x where x.business_id = b.id and x.status in ('pending','confirmed') and x.check_in >= current_date)::int as upcoming,
        (select coalesce(sum(total_minor),0) from reservations x where x.business_id = b.id and x.status in ('confirmed','checked_in','checked_out'))::bigint as revenue_minor, b.currency
      from businesses b join cities c on c.id = b.city_id where b.kind = 'hotel' order by b.name`);
    return r.rows;
  }

  @Perms('catalog.moderate') @Get('admin/products')
  async products(@Query('search') search?: string) {
    const rows = await db.execute(sql`
      select p.id, p.name, p.price_minor, p.currency, p.stock, p.status, b.name as business, b.id as business_id, cat.name as category, p.created_at
      from products p join businesses b on b.id = p.business_id left join categories cat on cat.id = p.category_id
      ${search ? sql`where p.name ilike ${'%' + search + '%'} or b.name ilike ${'%' + search + '%'}` : sql``} order by p.created_at desc limit 300`);
    return rows.rows;
  }

  @Perms('catalog.moderate') @Patch('admin/products/:id')
  async moderateProduct(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const d = parse(z.object({ status: z.enum(['active', 'draft', 'archived']), reason: z.string().min(3) }), body);
    const [p] = await db.update(schema.products).set({ status: d.status }).where(eq(schema.products.id, id)).returning();
    if (!p) throw notFound('Product');
    await audit(u.id, 'product.moderated', 'product', id, d);
    return p;
  }

  @Perms('settings.manage') @Get('admin/jobs')
  jobs() { return jobNames(); }

  @Perms('settings.manage') @Post('admin/jobs/:name/run')
  async run(@CurrentUser() u: AuthUser, @Param('name') name: string) {
    const r = await runJob(name);
    await audit(u.id, 'job.run', 'job', name, r as any);
    return r;
  }

  /* ───── Support ───── */
  @Post('support/tickets')
  async open(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const d = parse(z.object({
      subject: z.string().trim().min(3).max(150), category: z.enum(['payment', 'membership', 'order', 'bnpl', 'appointment', 'hotel', 'business', 'complaint', 'other']),
      message: z.string().trim().min(5).max(5000), businessId: z.string().uuid().optional(), priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
    }), body);
    const [m] = await db.select().from(schema.memberships).where(eq(schema.memberships.userId, u.id));
    const priority = m?.level === 'vip' && d.priority === 'normal' ? 'high' : d.priority; // VIP priority support
    const t = await db.transaction(async (tx) => {
      const [t] = await tx.insert(schema.supportTickets).values({ ticketNumber: `TCK-${randomCode(7)}`, userId: u.id, businessId: d.businessId, subject: d.subject, category: d.category, priority }).returning();
      await tx.insert(schema.supportMessages).values({ ticketId: t.id, authorId: u.id, body: d.message });
      return t;
    });
    await notifyAdmins('support.handle', { type: 'admin_support_ticket', title: `New ${priority} ticket`, body: `${t.ticketNumber}: ${d.subject}`, link: `/admin/support/${t.id}` });
    return t;
  }

  @Get('support/tickets')
  async mine(@CurrentUser() u: AuthUser) {
    return db.select().from(schema.supportTickets).where(eq(schema.supportTickets.userId, u.id)).orderBy(desc(schema.supportTickets.updatedAt));
  }

  @Get('support/tickets/:id')
  async ticket(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const [t] = await db.select().from(schema.supportTickets).where(eq(schema.supportTickets.id, id));
    if (!t) throw notFound('Ticket');
    const staff = hasPerm(u, 'support.handle');
    if (t.userId !== u.id && !staff) throw forbidden();
    const msgs = await db.select({ m: schema.supportMessages, author: schema.users.fullName, authorType: schema.users.accountType }).from(schema.supportMessages)
      .innerJoin(schema.users, eq(schema.users.id, schema.supportMessages.authorId)).where(eq(schema.supportMessages.ticketId, id)).orderBy(schema.supportMessages.createdAt);
    const [owner] = await db.select({ fullName: schema.users.fullName, email: schema.users.email, phone: schema.users.phone }).from(schema.users).where(eq(schema.users.id, t.userId));
    return { ...t, requester: staff ? owner : undefined, messages: msgs.filter((x) => staff || !x.m.internal).map((x) => ({ ...x.m, author: x.author, fromStaff: x.authorType === 'admin' })) };
  }

  @Post('support/tickets/:id/messages') @UseInterceptors(upload)
  async reply(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown, @UploadedFile() file?: UF) {
    const d = parse(z.object({ body: z.string().trim().min(1).max(5000), internal: z.coerce.boolean().optional() }), body);
    const [t] = await db.select().from(schema.supportTickets).where(eq(schema.supportTickets.id, id));
    if (!t) throw notFound('Ticket');
    const staff = hasPerm(u, 'support.handle');
    if (t.userId !== u.id && !staff) throw forbidden();
    const f = file ? await storeFile(file, { ownerUserId: u.id, visibility: 'private', purpose: 'support_attachment', allowPdf: true }) : null;
    const [m] = await db.insert(schema.supportMessages).values({ ticketId: id, authorId: u.id, body: d.body, internal: staff && !!d.internal, fileId: f?.id }).returning();
    const status = staff ? (d.internal ? t.status : 'waiting_customer') : t.status === 'waiting_customer' || t.status === 'resolved' ? 'in_progress' : t.status;
    await db.update(schema.supportTickets).set({ status, updatedAt: new Date(), assignedTo: staff && !t.assignedTo ? u.id : t.assignedTo }).where(eq(schema.supportTickets.id, id));
    if (staff && !d.internal) await notify(t.userId, { type: 'support_reply', title: `Reply on ${t.ticketNumber}`, body: d.body.slice(0, 140), link: `/member/support/${id}` });
    return m;
  }

  @Perms('support.handle') @Get('admin/support')
  async queue(@Query('status') status?: string) {
    return db.select({ t: schema.supportTickets, requester: schema.users.fullName }).from(schema.supportTickets).innerJoin(schema.users, eq(schema.users.id, schema.supportTickets.userId))
      .where(status ? eq(schema.supportTickets.status, status as any) : inArray(schema.supportTickets.status, ['open', 'in_progress', 'waiting_customer']))
      .orderBy(sql`case ${schema.supportTickets.priority} when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end`, desc(schema.supportTickets.updatedAt)).limit(300);
  }

  @Perms('support.handle') @Patch('admin/support/:id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const d = parse(z.object({ status: z.enum(['open', 'in_progress', 'waiting_customer', 'resolved', 'closed']).optional(), assignedTo: z.string().uuid().nullable().optional(), priority: z.enum(['low', 'normal', 'high', 'urgent']).optional() }), body);
    const [t] = await db.update(schema.supportTickets).set({ ...d, updatedAt: new Date() }).where(eq(schema.supportTickets.id, id)).returning();
    if (!t) throw notFound('Ticket');
    await audit(u.id, 'support.updated', 'support_ticket', id, d);
    if (d.status === 'resolved') await notify(t.userId, { type: 'support_resolved', title: `${t.ticketNumber} resolved`, body: 'Reply if you need more help.', link: `/member/support/${id}` });
    return t;
  }

  @Perms('reports.view') @Get('admin/reports')
  async reports(@Query('from') from?: string, @Query('to') to?: string) {
    const f = from ?? new Date(Date.now() - 30 * 86_400_000).toISOString();
    const t = to ?? new Date().toISOString();
    const q = (s: any) => db.execute(s).then((r) => r.rows);
    return {
      from: f, to: t,
      transactionsByKind: await q(sql`select kind, status, count(*)::int as n, coalesce(sum(amount_usd_minor),0)::bigint as usd_minor from payment_intents where created_at between ${f} and ${t} group by kind, status order by kind`),
      salesByCity: await q(sql`select c.name as city, count(*)::int as n, coalesce(sum(pi.amount_usd_minor),0)::bigint as usd_minor from payment_intents pi join businesses b on b.id = pi.business_id join cities c on c.id = b.city_id where pi.status in ('succeeded','partially_refunded') and pi.kind in ('order','qr','hotel','appointment','service') and pi.paid_at between ${f} and ${t} group by c.name`),
      salesByCurrency: await q(sql`select currency, count(*)::int as n, coalesce(sum(final_minor),0)::bigint as amount_minor, coalesce(sum(amount_usd_minor),0)::bigint as usd_minor from payment_intents where status in ('succeeded','partially_refunded') and paid_at between ${f} and ${t} group by currency`),
      membersByStatus: await q(sql`select application_status, count(*)::int as n from member_profiles group by 1`),
      businessesByCategory: await q(sql`select cat.name, count(*)::int as n from businesses b join categories cat on cat.id = b.category_id where b.status = 'approved' group by 1 order by 2 desc`),
      discountSavings: await q(sql`select membership_level, coalesce(sum(round(discount_minor * fx_rate)),0)::bigint as usd_minor from payment_intents where status in ('succeeded','partially_refunded') and paid_at between ${f} and ${t} group by 1`),
    };
  }
}
