/** Phase 2: discount engine service, discount administration, VIP qualification & membership management. */
import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type DbOrTx } from '../db/db';
import { CurrentUser, Perms, type AuthUser } from '../common/auth';
import { bad, ipOf, notFound, parse } from '../common/http';
import { audit, convertToUsd, getSettings } from '../core/core';
import { notify, notifyAdmins } from '../core/notify';
import { applyDiscount, calendarPeriod, resolveCommission, resolveDiscount, vipExpiry, vipProgress, type DiscountRuleLike } from '../domain/rules';
import { activeMembership } from './access';

/* ───────────────────────── Discount service ───────────────────────── */

export async function loadDiscountRules(conn: DbOrTx = db): Promise<DiscountRuleLike[]> {
  const rules = await conn.select().from(schema.discountRules).where(eq(schema.discountRules.status, 'active'));
  if (!rules.length) return [];
  const excl = await conn.select().from(schema.discountExclusions).where(inArray(schema.discountExclusions.ruleId, rules.map((r) => r.id)));
  return rules.map((r) => ({ ...r, excludedProductIds: excl.filter((e) => e.ruleId === r.id).map((e) => e.productId) }));
}

export interface QuoteLine { productId?: string | null; serviceId?: string | null; amountMinor: number }

/**
 * Server-side price quote. Clients never send discount values: they are always recomputed here from the
 * member's verified membership level and the active rules.
 */
export async function quote(conn: DbOrTx, userId: string | null, business: typeof schema.businesses.$inferSelect, lines: QuoteLine[]) {
  const membership = userId ? await activeMembership(userId, conn) : null;
  const level = membership?.level ?? null;
  const settings = await getSettings(conn);
  const rules = await loadDiscountRules(conn);
  const total = lines.reduce((s, l) => s + l.amountMinor, 0);
  const { usdMinor: purchaseUsdMinor } = await convertToUsd(total, business.currency, conn);
  const ruleIds = new Set<string>();
  const priced = lines.map((l) => {
    const d = resolveDiscount(rules, {
      level, countryId: business.countryId, cityId: business.cityId, categoryId: business.categoryId, businessId: business.id,
      productId: l.productId ?? null, serviceId: l.serviceId ?? null, purchaseUsdMinor, now: new Date(),
      allowStacking: settings.allow_discount_stacking, maxStackedBps: settings.max_stacked_discount_bps,
    });
    d.ruleIds.forEach((id) => ruleIds.add(id));
    return { ...l, ...applyDiscount(l.amountMinor, d.bps), ruleIds: d.ruleIds };
  });
  const discountMinor = priced.reduce((s, p) => s + p.discountMinor, 0);
  return {
    level, currency: business.currency, lines: priced, originalMinor: total, discountMinor, finalMinor: total - discountMinor,
    // Report the rule rate when every line shares it (rounding to cents would otherwise show e.g. 5.04%).
    bps: priced.every((p) => p.bps === priced[0]?.bps) ? (priced[0]?.bps ?? 0) : total ? Math.round((discountMinor * 10_000) / total) : 0, ruleIds: [...ruleIds],
  };
}

/** Member-facing price for display (catalogue). Same engine, single line. */
export async function displayPrice(conn: DbOrTx, level: 'standard' | 'vip' | null, business: typeof schema.businesses.$inferSelect, productId: string | null, amountMinor: number, rules: DiscountRuleLike[]) {
  const ctx = { countryId: business.countryId, cityId: business.cityId, categoryId: business.categoryId, businessId: business.id, productId, purchaseUsdMinor: Number.MAX_SAFE_INTEGER, now: new Date(), allowStacking: false };
  const std = resolveDiscount(rules, { ...ctx, level: 'standard' });
  const vip = resolveDiscount(rules, { ...ctx, level: 'vip' });
  const mine = level ? (level === 'vip' ? vip : std) : null;
  return {
    priceMinor: amountMinor, standardBps: std.bps, vipBps: vip.bps,
    memberPriceMinor: mine ? applyDiscount(amountMinor, mine.bps).finalMinor : null,
    standardPriceMinor: applyDiscount(amountMinor, std.bps).finalMinor, vipPriceMinor: applyDiscount(amountMinor, vip.bps).finalMinor,
  };
}

export async function commissionFor(conn: DbOrTx, business: typeof schema.businesses.$inferSelect, kind: string) {
  const rules = await conn.select().from(schema.commissionRules).where(eq(schema.commissionRules.active, true));
  const settings = await getSettings(conn);
  return resolveCommission(rules, { countryId: business.countryId, cityId: business.cityId, categoryId: business.categoryId, businessId: business.id, kind }, settings.default_commission_bps);
}

/* ───────────────────────── VIP qualification ───────────────────────── */

export const QUALIFYING_KINDS = ['order', 'qr', 'hotel', 'appointment', 'service'];

/** Settled purchase value in USD for a period, net of refunds. Cancelled/failed/expired intents never count. */
export async function qualifyingSpendUsd(userId: string, start: Date, end: Date, conn: DbOrTx = db) {
  const r = await conn.execute<{ total: string | null }>(sql`
    select coalesce(sum(amount_usd_minor - round(amount_usd_minor * refunded_minor::numeric / nullif(final_minor, 0))), 0) as total
    from payment_intents
    where payer_user_id = ${userId} and status in ('succeeded', 'partially_refunded')
      and kind in ('order', 'qr', 'hotel', 'appointment', 'service')
      and paid_at >= ${start.toISOString()} and paid_at < ${end.toISOString()}`);
  return Number(r.rows[0].total ?? 0);
}

export async function upgradeToVip(conn: DbOrTx, userId: string, reason: string, actorId: string | null) {
  const settings = await getSettings(conn);
  const now = new Date();
  await conn.update(schema.memberships).set({ level: 'vip', vipSince: now, expiresAt: vipExpiry(settings.vip_validity_policy, now), updatedAt: now }).where(eq(schema.memberships.userId, userId));
  await conn.insert(schema.membershipHistory).values({ userId, fromLevel: 'standard', toLevel: 'vip', reason, actorId });
  await notify(userId, { type: 'vip_upgrade', title: 'You are now a GAMBER VIP', body: 'Enjoy 10% discounts on eligible categories, VIP privileges at participating hotels and hospitals, and priority support. Your VIP card is ready.', link: '/member/card', channels: ['email', 'sms'] }, conn);
}

/** Runs after every settled purchase. Records eligibility once per month and applies the approval policy. */
export async function checkVipEligibility(userId: string) {
  const m = await activeMembership(userId);
  if (!m || m.level !== 'standard') return null;
  const settings = await getSettings();
  const { period, start, end } = calendarPeriod(new Date());
  const spend = await qualifyingSpendUsd(userId, start, end);
  const progress = vipProgress(spend, settings.vip_threshold_usd_minor);
  if (!progress.eligible) return progress;
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(schema.vipQualifications).where(and(eq(schema.vipQualifications.userId, userId), eq(schema.vipQualifications.period, period)));
    if (existing) return progress;
    const auto = settings.vip_approval_policy === 'auto';
    const [q] = await tx.insert(schema.vipQualifications).values({
      userId, period, qualifyingUsdMinor: spend, thresholdUsdMinor: settings.vip_threshold_usd_minor, status: auto ? 'auto_upgraded' : 'eligible', decidedAt: auto ? new Date() : null,
    }).returning();
    await notify(userId, { type: 'vip_eligible', title: 'You reached VIP eligibility', body: `Your qualifying purchases this month reached $${(spend / 100).toFixed(2)}. ${auto ? 'Your account is being upgraded.' : 'Our team will confirm your upgrade shortly.'}`, link: '/member/vip' }, tx);
    await notifyAdmins('vip.manage', { type: 'admin_vip_eligible', title: 'Member reached VIP eligibility', body: `${m.profile.memberNumber} spent $${(spend / 100).toFixed(2)} in ${period}. Policy: ${settings.vip_approval_policy}.`, link: '/admin/vip' }, tx);
    if (auto) await upgradeToVip(tx, userId, `Automatic upgrade: $${(spend / 100).toFixed(2)} qualifying purchases in ${period}`, null);
    await audit(null, auto ? 'vip.auto_upgraded' : 'vip.eligible', 'member', userId, { qualificationId: q.id, spend, period }, undefined, tx);
    return progress;
  });
}

/** Expires or re-qualifies VIP memberships according to the configured validity policy. */
export async function processVipExpiries() {
  const settings = await getSettings();
  const due = await db.select().from(schema.memberships).where(and(eq(schema.memberships.level, 'vip'), sql`${schema.memberships.expiresAt} is not null and ${schema.memberships.expiresAt} < now()`));
  let downgraded = 0, renewed = 0;
  for (const m of due) {
    const prev = calendarPeriod(new Date(Date.now() - 20 * 86_400_000));
    const spend = await qualifyingSpendUsd(m.userId, prev.start, prev.end);
    await db.transaction(async (tx) => {
      if (spend >= settings.vip_threshold_usd_minor) {
        await tx.update(schema.memberships).set({ expiresAt: vipExpiry(settings.vip_validity_policy, new Date()) }).where(eq(schema.memberships.id, m.id));
        await tx.insert(schema.membershipHistory).values({ userId: m.userId, fromLevel: 'vip', toLevel: 'vip', reason: `Re-qualified with $${(spend / 100).toFixed(2)} in ${prev.period}` });
        renewed++;
      } else {
        await tx.update(schema.memberships).set({ level: 'standard', expiresAt: null, updatedAt: new Date() }).where(eq(schema.memberships.id, m.id));
        await tx.insert(schema.membershipHistory).values({ userId: m.userId, fromLevel: 'vip', toLevel: 'standard', reason: 'VIP period ended without re-qualification' });
        await tx.update(schema.bnplAccounts).set({ status: 'suspended', statusReason: 'VIP membership ended' }).where(and(eq(schema.bnplAccounts.userId, m.userId), eq(schema.bnplAccounts.status, 'active')));
        await notify(m.userId, { type: 'vip_expired', title: 'VIP period ended', body: `Spend $${(settings.vip_threshold_usd_minor / 100).toFixed(0)} in a calendar month to return to VIP.`, link: '/member/vip' }, tx);
        downgraded++;
      }
    });
  }
  return { renewed, downgraded };
}

/* ───────────────────────── Controller ───────────────────────── */

const RuleSchema = z.object({
  name: z.string().trim().min(3).max(120), description: z.string().trim().max(500).nullable().optional(),
  kind: z.enum(['membership', 'promotion']), membershipLevel: z.enum(['standard', 'vip', 'any']),
  percent: z.coerce.number().min(0).max(100).transform((v) => Math.round(v * 100)),
  countryId: z.string().uuid().nullable().optional(), cityId: z.string().uuid().nullable().optional(), categoryId: z.string().uuid().nullable().optional(),
  businessId: z.string().uuid().nullable().optional(), productId: z.string().uuid().nullable().optional(), serviceId: z.string().uuid().nullable().optional(),
  minSpendUsd: z.coerce.number().min(0).default(0).transform((v) => Math.round(v * 100)),
  startsAt: z.coerce.date().nullable().optional(), endsAt: z.coerce.date().nullable().optional(),
  stackable: z.boolean().default(false), excludedProductIds: z.array(z.string().uuid()).max(500).default([]),
});

@Controller()
export class PricingController {
  @Get('membership/vip-progress')
  async vipProgressMe(@CurrentUser() u: AuthUser) {
    const settings = await getSettings();
    const { period, start, end } = calendarPeriod(new Date());
    const spend = await qualifyingSpendUsd(u.id, start, end);
    const m = await activeMembership(u.id);
    return {
      period, level: m?.level ?? null, status: m?.membership.status ?? null, vipSince: m?.membership.vipSince ?? null, expiresAt: m?.membership.expiresAt ?? null,
      approvalPolicy: settings.vip_approval_policy, validityPolicy: settings.vip_validity_policy,
      ...vipProgress(spend, settings.vip_threshold_usd_minor),
      history: await db.select().from(schema.membershipHistory).where(eq(schema.membershipHistory.userId, u.id)).orderBy(desc(schema.membershipHistory.createdAt)),
      qualifications: await db.select().from(schema.vipQualifications).where(eq(schema.vipQualifications.userId, u.id)).orderBy(desc(schema.vipQualifications.createdAt)),
    };
  }

  /** Discounts that apply to a business (read-only for businesses and members). */
  @Get('businesses/:id/discounts')
  async businessDiscounts(@Param('id') id: string) {
    const [b] = await db.select().from(schema.businesses).where(eq(schema.businesses.id, id));
    if (!b) throw notFound('Business');
    const rules = await loadDiscountRules();
    const now = new Date();
    const applicable = rules.filter((r) => (!r.countryId || r.countryId === b.countryId) && (!r.cityId || r.cityId === b.cityId) && (!r.categoryId || r.categoryId === b.categoryId) && (!r.businessId || r.businessId === b.id) && (!r.endsAt || r.endsAt > now));
    const p = await displayPrice(db, null, b, null, 10_000, rules);
    return { standardBps: p.standardBps, vipBps: p.vipBps, rules: applicable.map(({ excludedProductIds, ...r }) => ({ ...r, excludedCount: excludedProductIds?.length ?? 0 })) };
  }

  /* Admin: discount rules */
  @Perms('discounts.manage') @Get('admin/discounts')
  async list() {
    const rules = await db.select().from(schema.discountRules).orderBy(desc(schema.discountRules.createdAt));
    const excl = await db.select().from(schema.discountExclusions);
    const usage = await db.execute<{ rule_id: string; uses: string; savings_usd: string }>(sql`select rule_id, count(*) as uses, sum(savings_usd_minor) as savings_usd from discount_usages group by rule_id`);
    return rules.map((r) => ({
      ...r, excludedProductIds: excl.filter((e) => e.ruleId === r.id).map((e) => e.productId),
      uses: Number(usage.rows.find((x) => x.rule_id === r.id)?.uses ?? 0), savingsUsdMinor: Number(usage.rows.find((x) => x.rule_id === r.id)?.savings_usd ?? 0),
    }));
  }

  @Perms('discounts.manage') @Post('admin/discounts')
  async create(@Body() body: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const { percent, minSpendUsd, excludedProductIds, ...d } = parse(RuleSchema, body);
    if (d.startsAt && d.endsAt && d.endsAt <= d.startsAt) throw bad('End date must be after start date');
    const rule = await db.transaction(async (tx) => {
      const [r] = await tx.insert(schema.discountRules).values({ ...d, percentBps: percent, minSpendUsdMinor: minSpendUsd, createdBy: u.id }).returning();
      if (excludedProductIds.length) await tx.insert(schema.discountExclusions).values(excludedProductIds.map((productId) => ({ ruleId: r.id, productId })));
      return r;
    });
    await audit(u.id, 'discount.created', 'discount_rule', rule.id, { ...d, percentBps: percent }, ipOf(req));
    return rule;
  }

  @Perms('discounts.manage') @Patch('admin/discounts/:id')
  async update(@Param('id') id: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const parsed = parse(RuleSchema.partial().extend({ status: z.enum(['active', 'suspended']).optional() }), body);
    const { percent, minSpendUsd, excludedProductIds, ...d } = parsed;
    const set: any = { ...d, updatedAt: new Date() };
    if (percent !== undefined) set.percentBps = percent;
    if (minSpendUsd !== undefined && 'minSpendUsd' in (body as any)) set.minSpendUsdMinor = minSpendUsd;
    const [r] = await db.transaction(async (tx) => {
      const out = await tx.update(schema.discountRules).set(set).where(eq(schema.discountRules.id, id)).returning();
      if (excludedProductIds && 'excludedProductIds' in (body as any)) {
        await tx.delete(schema.discountExclusions).where(eq(schema.discountExclusions.ruleId, id));
        if (excludedProductIds.length) await tx.insert(schema.discountExclusions).values(excludedProductIds.map((productId) => ({ ruleId: id, productId })));
      }
      return out;
    });
    if (!r) throw notFound('Discount rule');
    await audit(u.id, 'discount.updated', 'discount_rule', id, set, ipOf(req));
    return r;
  }

  @Perms('discounts.manage') @Delete('admin/discounts/:id')
  async remove(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    // Rules with usage history are suspended rather than deleted to keep reports intact.
    const used = await db.select({ id: schema.discountUsages.id }).from(schema.discountUsages).where(eq(schema.discountUsages.ruleId, id)).limit(1);
    if (used.length) await db.update(schema.discountRules).set({ status: 'suspended' }).where(eq(schema.discountRules.id, id));
    else await db.delete(schema.discountRules).where(eq(schema.discountRules.id, id));
    await audit(u.id, used.length ? 'discount.suspended' : 'discount.deleted', 'discount_rule', id);
    return { ok: true, suspended: !!used.length };
  }

  @Perms('discounts.manage') @Get('admin/discounts/report')
  async report(@Query('from') from?: string, @Query('to') to?: string) {
    const f = from ? new Date(from) : new Date(Date.now() - 30 * 86_400_000);
    const t = to ? new Date(to) : new Date();
    const r = await db.execute(sql`
      select dr.id, dr.name, dr.kind, dr.membership_level, count(du.id)::int as uses, coalesce(sum(du.savings_usd_minor), 0)::bigint as savings_usd_minor
      from discount_rules dr left join discount_usages du on du.rule_id = dr.id and du.created_at between ${f.toISOString()} and ${t.toISOString()}
      group by dr.id order by savings_usd_minor desc`);
    const byLevel = await db.execute(sql`
      select membership_level, count(*)::int as transactions, coalesce(sum(round(discount_minor * coalesce(fx_rate, 1))), 0)::bigint as savings_usd_minor
      from payment_intents where status in ('succeeded','partially_refunded') and paid_at between ${f.toISOString()} and ${t.toISOString()} group by membership_level`);
    return { from: f, to: t, rules: r.rows, byLevel: byLevel.rows };
  }

  /* Admin: VIP management */
  @Perms('vip.manage') @Get('admin/vip')
  async vipList(@Query('status') status?: string) {
    const rows = await db.select({ q: schema.vipQualifications, name: schema.users.fullName, memberNumber: schema.memberProfiles.memberNumber, level: schema.memberships.level })
      .from(schema.vipQualifications).innerJoin(schema.users, eq(schema.users.id, schema.vipQualifications.userId))
      .innerJoin(schema.memberProfiles, eq(schema.memberProfiles.userId, schema.vipQualifications.userId))
      .innerJoin(schema.memberships, eq(schema.memberships.userId, schema.vipQualifications.userId))
      .where(status ? eq(schema.vipQualifications.status, status as any) : undefined).orderBy(desc(schema.vipQualifications.createdAt)).limit(200);
    const counts = await db.execute(sql`select level, status, count(*)::int as n from memberships group by level, status`);
    return { qualifications: rows, counts: counts.rows, settings: await getSettings() };
  }

  @Perms('vip.manage') @Post('admin/vip/:id/decision')
  async vipDecision(@Param('id') id: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const d = parse(z.object({ decision: z.enum(['approve', 'reject']), note: z.string().max(500).optional() }), body);
    await db.transaction(async (tx) => {
      const [q] = await tx.select().from(schema.vipQualifications).where(eq(schema.vipQualifications.id, id)).for('update');
      if (!q) throw notFound('Qualification');
      if (q.status !== 'eligible') throw bad('Already decided');
      await tx.update(schema.vipQualifications).set({ status: d.decision === 'approve' ? 'approved' : 'rejected', decidedBy: u.id, decidedAt: new Date(), note: d.note }).where(eq(schema.vipQualifications.id, id));
      if (d.decision === 'approve') await upgradeToVip(tx, q.userId, `Approved by administrator (${q.period})`, u.id);
      else await notify(q.userId, { type: 'vip_rejected', title: 'VIP upgrade not approved', body: d.note ?? 'Please contact support for details.' }, tx);
      await audit(u.id, `vip.${d.decision}`, 'member', q.userId, { qualificationId: id, note: d.note }, ipOf(req), tx);
    });
    return { ok: true };
  }

  @Perms('vip.manage') @Post('admin/members/:id/membership')
  async setLevel(@Param('id') id: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const d = parse(z.object({ level: z.enum(['standard', 'vip']), reason: z.string().trim().min(3).max(500) }), body);
    await db.transaction(async (tx) => {
      const [m] = await tx.select().from(schema.memberships).where(eq(schema.memberships.userId, id));
      if (!m) throw notFound('Membership');
      if (m.level === d.level) throw bad(`Member is already ${d.level}`);
      if (d.level === 'vip') await upgradeToVip(tx, id, `Manual: ${d.reason}`, u.id);
      else {
        await tx.update(schema.memberships).set({ level: 'standard', expiresAt: null }).where(eq(schema.memberships.userId, id));
        await tx.insert(schema.membershipHistory).values({ userId: id, fromLevel: 'vip', toLevel: 'standard', reason: `Manual: ${d.reason}`, actorId: u.id });
        await tx.update(schema.bnplAccounts).set({ status: 'suspended', statusReason: 'VIP membership removed' }).where(and(eq(schema.bnplAccounts.userId, id), eq(schema.bnplAccounts.status, 'active')));
      }
      await audit(u.id, 'membership.level_changed', 'member', id, d, ipOf(req), tx);
    });
    return { ok: true };
  }
}
