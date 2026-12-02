/** Phase 8: commissions, subscriptions, advertising, settlements, revenue & business analytics. */
import { Body, Controller, Get, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { and, desc, eq, inArray, isNull, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db/db';
import { CurrentUser, Perms, hasPerm, type AuthUser } from '../common/auth';
import { bad, forbidden, ipOf, notFound, parse } from '../common/http';
import { randomCode } from '../common/crypto';
import { formatMinor } from '../common/money';
import { Accounts, audit, postJournal, currentRate } from '../core/core';
import { notify, notifyAdmins, notifyBusiness } from '../core/notify';
import { assertBusinessAccess } from './access';
import { createIntent, registerIntentHooks, requestRefund, MARKET_KINDS } from './payments';

/* ───────────── Hooks ───────────── */
registerIntentHooks('subscription', {
  async onSuccess(tx, i, after) {
    const [s] = await tx.select().from(schema.businessSubscriptions).where(eq(schema.businessSubscriptions.id, i.subscriptionId!));
    await activateSubscription(tx, s.id, s.businessId);
    after.push(() => notifyBusiness(s.businessId, 'finance.view', { type: 'subscription_renewal', title: 'Subscription active', body: 'Your GAMBER subscription payment was received and your plan is active.', link: `/business/${s.businessId}/subscription` }));
  },
  async onClosed(tx, i) {
    await tx.update(schema.businessSubscriptions).set({ status: 'cancelled' }).where(and(eq(schema.businessSubscriptions.id, i.subscriptionId!), eq(schema.businessSubscriptions.status, 'pending_payment')));
  },
});
registerIntentHooks('advertising', {
  async onSuccess(tx, i, after) {
    const [c] = await tx.update(schema.adCampaigns).set({ status: 'pending_approval' }).where(eq(schema.adCampaigns.id, i.campaignId!)).returning();
    after.push(() => notifyAdmins('ads.manage', { type: 'admin_ad_review', title: 'Advertisement awaiting approval', body: c.title, link: '/admin/advertising' }));
  },
  async onClosed(tx, i) {
    await tx.update(schema.adCampaigns).set({ status: 'rejected', reviewNote: 'Payment not completed' }).where(and(eq(schema.adCampaigns.id, i.campaignId!), eq(schema.adCampaigns.status, 'pending_payment')));
  },
});

async function activateSubscription(tx: any, subscriptionId: string, businessId: string) {
  await tx.update(schema.businessSubscriptions).set({ status: 'expired', periodEnd: new Date() })
    .where(and(eq(schema.businessSubscriptions.businessId, businessId), eq(schema.businessSubscriptions.status, 'active')));
  const end = new Date(); end.setUTCMonth(end.getUTCMonth() + 1);
  await tx.update(schema.businessSubscriptions).set({ status: 'active', periodStart: new Date(), periodEnd: end }).where(eq(schema.businessSubscriptions.id, subscriptionId));
}

/** Renews free plans, expires unpaid ones (falling back to Basic), and ends finished ad campaigns. */
export async function processSubscriptionsAndAds() {
  const now = new Date();
  const due = await db.select().from(schema.businessSubscriptions).where(and(eq(schema.businessSubscriptions.status, 'active'), lte(schema.businessSubscriptions.periodEnd, now)));
  const [basic] = await db.select().from(schema.subscriptionPlans).where(eq(schema.subscriptionPlans.code, 'BASIC'));
  for (const s of due) {
    await db.transaction(async (tx) => {
      if (s.priceMinor === 0) {
        const end = new Date(); end.setUTCMonth(end.getUTCMonth() + 1);
        await tx.update(schema.businessSubscriptions).set({ periodStart: now, periodEnd: end }).where(eq(schema.businessSubscriptions.id, s.id));
        return;
      }
      await tx.update(schema.businessSubscriptions).set({ status: 'expired' }).where(eq(schema.businessSubscriptions.id, s.id));
      if (basic) {
        const end = new Date(); end.setUTCMonth(end.getUTCMonth() + 1);
        await tx.insert(schema.businessSubscriptions).values({ businessId: s.businessId, planId: basic.id, status: 'active', priceMinor: 0, currency: s.currency, periodStart: now, periodEnd: end });
      }
      await notifyBusiness(s.businessId, 'finance.view', { type: 'subscription_renewal', title: 'Subscription expired', body: 'Your paid plan expired and you were moved to Basic. Renew any time.', link: `/business/${s.businessId}/subscription` }, tx);
    });
  }
  const ended = await db.update(schema.adCampaigns).set({ status: 'ended' }).where(and(eq(schema.adCampaigns.status, 'approved'), lte(schema.adCampaigns.endsAt, now))).returning();
  return { subscriptionsProcessed: due.length, campaignsEnded: ended.length };
}

/* ───────────── Settlement calculation (ledger is the source of truth) ───────────── */
async function payableBalance(businessId: string, currency: string) {
  const r = await db.execute<{ bal: string }>(sql`
    select coalesce(sum(l.credit_minor - l.debit_minor), 0) as bal from ledger_lines l join ledger_accounts a on a.id = l.account_id
    where a.code = ${Accounts.businessPayable(businessId, currency).code}`);
  return Number(r.rows[0].bal);
}
async function reservedInSettlements(businessId: string, currency: string) {
  const r = await db.execute<{ s: string }>(sql`select coalesce(sum(net_minor), 0) as s from settlements where business_id = ${businessId} and currency = ${currency} and status in ('draft','approved')`);
  return Number(r.rows[0].s);
}

export async function buildSettlement(businessId: string, currency: string, periodEnd: Date, actorId: string) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`settle:${businessId}:${currency}`}))`);
    const intents = await tx.select().from(schema.paymentIntents).where(and(
      eq(schema.paymentIntents.businessId, businessId), eq(schema.paymentIntents.currency, currency), inArray(schema.paymentIntents.kind, MARKET_KINDS),
      inArray(schema.paymentIntents.status, ['succeeded', 'partially_refunded', 'refunded']), isNull(schema.paymentIntents.settlementId), lte(schema.paymentIntents.paidAt, periodEnd)));
    const net = (await payableBalance(businessId, currency)) - (await reservedInSettlements(businessId, currency));
    if (!intents.length && net <= 0) return null;
    if (net < 0) throw bad(`The business owes ${formatMinor(-net, currency)} (refunds exceed sales); nothing to settle`);
    const gross = intents.reduce((s, i) => s + i.finalMinor, 0);
    const commission = intents.reduce((s, i) => s + i.commissionMinor - Math.floor((i.commissionMinor * i.refundedMinor) / Math.max(1, i.finalMinor)), 0);
    const fees = intents.reduce((s, i) => s + i.feeMinor - Math.floor((i.feeMinor * i.refundedMinor) / Math.max(1, i.finalMinor)), 0);
    const refunds = intents.reduce((s, i) => s + i.refundedMinor, 0);
    const start = intents.length ? new Date(Math.min(...intents.map((i) => +i.paidAt!))) : periodEnd;
    const [s] = await tx.insert(schema.settlements).values({
      settlementNumber: `STL-${randomCode(8)}`, businessId, currency, periodStart: start, periodEnd, transactionCount: intents.length,
      grossMinor: gross, commissionMinor: commission, feeMinor: fees, refundMinor: refunds, netMinor: net, createdBy: actorId,
    }).returning();
    if (intents.length) await tx.update(schema.paymentIntents).set({ settlementId: s.id }).where(inArray(schema.paymentIntents.id, intents.map((i) => i.id)));
    await audit(actorId, 'settlement.created', 'settlement', s.id, { businessId, net, gross }, undefined, tx);
    return s;
  });
}

const PlanSchema = z.object({
  name: z.string().min(2), description: z.string().max(500).optional(), prices: z.object({ USD: z.number().int().min(0), SOS: z.number().int().min(0), KES: z.number().int().min(0) }),
  maxProducts: z.number().int().min(1).nullable(), maxStaff: z.number().int().min(1), features: z.array(z.string()).default([]), active: z.boolean().default(true),
});

@Controller()
export class RevenueController {
  /* ───── Commission rules ───── */
  @Perms('commissions.manage') @Get('admin/commissions')
  async commissions() {
    return db.select().from(schema.commissionRules).orderBy(desc(schema.commissionRules.createdAt));
  }

  @Perms('commissions.manage') @Post('admin/commissions')
  async addCommission(@CurrentUser() u: AuthUser, @Body() body: unknown, @Req() req: Request) {
    const d = parse(z.object({
      name: z.string().min(2), ratePercent: z.coerce.number().min(0).max(50), countryId: z.string().uuid().nullable().optional(), cityId: z.string().uuid().nullable().optional(),
      categoryId: z.string().uuid().nullable().optional(), businessId: z.string().uuid().nullable().optional(), transactionKind: z.enum(['order', 'qr', 'hotel', 'appointment', 'service']).nullable().optional(),
    }), body);
    const { ratePercent, ...rest } = d;
    const [r] = await db.insert(schema.commissionRules).values({ ...rest, rateBps: Math.round(ratePercent * 100) }).returning();
    await audit(u.id, 'commission.created', 'commission_rule', r.id, d, ipOf(req));
    return r;
  }

  @Perms('commissions.manage') @Patch('admin/commissions/:id')
  async updateCommission(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const d = parse(z.object({ ratePercent: z.coerce.number().min(0).max(50).optional(), active: z.boolean().optional(), name: z.string().optional() }), body);
    const [r] = await db.update(schema.commissionRules).set({ ...(d.name ? { name: d.name } : {}), ...(d.active !== undefined ? { active: d.active } : {}), ...(d.ratePercent !== undefined ? { rateBps: Math.round(d.ratePercent * 100) } : {}) }).where(eq(schema.commissionRules.id, id)).returning();
    if (!r) throw notFound('Rule');
    await audit(u.id, 'commission.updated', 'commission_rule', id, d);
    return r;
  }

  /* ───── Subscription plans ───── */
  @Get('subscription-plans')
  async plans() {
    return db.select().from(schema.subscriptionPlans).where(eq(schema.subscriptionPlans.active, true)).orderBy(schema.subscriptionPlans.sort);
  }

  @Perms('subscriptions.manage') @Get('admin/subscriptions')
  async adminSubs() {
    const plans = await db.select().from(schema.subscriptionPlans).orderBy(schema.subscriptionPlans.sort);
    const subs = await db.select({ s: schema.businessSubscriptions, business: schema.businesses.name, plan: schema.subscriptionPlans.code }).from(schema.businessSubscriptions)
      .innerJoin(schema.businesses, eq(schema.businesses.id, schema.businessSubscriptions.businessId)).innerJoin(schema.subscriptionPlans, eq(schema.subscriptionPlans.id, schema.businessSubscriptions.planId))
      .orderBy(desc(schema.businessSubscriptions.createdAt)).limit(300);
    return { plans, subscriptions: subs };
  }

  @Perms('subscriptions.manage') @Patch('admin/subscription-plans/:id')
  async updatePlan(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const d = parse(PlanSchema.partial(), body);
    const [p] = await db.update(schema.subscriptionPlans).set(d).where(eq(schema.subscriptionPlans.id, id)).returning();
    if (!p) throw notFound('Plan');
    await audit(u.id, 'plan.updated', 'subscription_plan', id, d);
    return p;
  }

  @Get('businesses/:id/subscription')
  async businessSub(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const { business } = await assertBusinessAccess(u, id, 'finance.view');
    const history = await db.select({ s: schema.businessSubscriptions, plan: schema.subscriptionPlans }).from(schema.businessSubscriptions)
      .innerJoin(schema.subscriptionPlans, eq(schema.subscriptionPlans.id, schema.businessSubscriptions.planId)).where(eq(schema.businessSubscriptions.businessId, id)).orderBy(desc(schema.businessSubscriptions.createdAt));
    const pending = await db.select({ ref: schema.paymentIntents.reference, subId: schema.paymentIntents.subscriptionId }).from(schema.paymentIntents)
      .where(and(eq(schema.paymentIntents.businessId, id), eq(schema.paymentIntents.kind, 'subscription'), eq(schema.paymentIntents.status, 'awaiting_member')));
    return { currency: business.currency, current: history.find((h) => h.s.status === 'active') ?? null, history: history.map((h) => ({ ...h, paymentReference: pending.find((p) => p.subId === h.s.id)?.ref ?? null })), plans: await this.plans() };
  }

  @Post('businesses/:id/subscription')
  async subscribe(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const { business } = await assertBusinessAccess(u, id, 'finance.view', { requireApproved: true });
    if (business.ownerId !== u.id) throw forbidden('Only the owner can change the subscription');
    const d = parse(z.object({ planCode: z.string() }), body);
    const [plan] = await db.select().from(schema.subscriptionPlans).where(and(eq(schema.subscriptionPlans.code, d.planCode), eq(schema.subscriptionPlans.active, true)));
    if (!plan) throw notFound('Plan');
    const price = plan.prices[business.currency];
    if (price === undefined) throw bad('This plan is not priced in your currency');
    return db.transaction(async (tx) => {
      const [s] = await tx.insert(schema.businessSubscriptions).values({ businessId: id, planId: plan.id, status: price === 0 ? 'active' : 'pending_payment', priceMinor: price, currency: business.currency }).returning();
      if (price === 0) { await activateSubscription(tx, s.id, id); return { subscription: s, paymentReference: null }; }
      const intent = await createIntent(tx, { kind: 'subscription', source: 'online', status: 'awaiting_member', payerUserId: u.id, business, currency: business.currency, originalMinor: price, description: `GAMBER ${plan.name} plan – 1 month`, links: { subscriptionId: s.id }, ttlMinutes: 60 });
      await audit(u.id, 'subscription.requested', 'business', id, { plan: plan.code }, undefined, tx);
      return { subscription: s, paymentReference: intent.reference };
    });
  }

  /* ───── Advertising ───── */
  @Get('ad-packages')
  async packages() {
    return db.select().from(schema.adPackages).where(eq(schema.adPackages.active, true));
  }

  @Get('businesses/:id/campaigns')
  async campaigns(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await assertBusinessAccess(u, id, 'finance.view');
    return db.select({ c: schema.adCampaigns, pkg: schema.adPackages.name, placement: schema.adPackages.placement, reference: schema.paymentIntents.reference }).from(schema.adCampaigns)
      .innerJoin(schema.adPackages, eq(schema.adPackages.id, schema.adCampaigns.packageId)).leftJoin(schema.paymentIntents, eq(schema.paymentIntents.id, schema.adCampaigns.paymentIntentId))
      .where(eq(schema.adCampaigns.businessId, id)).orderBy(desc(schema.adCampaigns.createdAt));
  }

  @Post('businesses/:id/campaigns')
  async createCampaign(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const { business } = await assertBusinessAccess(u, id, 'finance.view', { requireApproved: true });
    const d = parse(z.object({
      packageId: z.string().uuid(), title: z.string().trim().min(3).max(80), body: z.string().trim().max(300).optional(),
      productId: z.string().uuid().optional(), cityId: z.string().uuid().optional(), startsAt: z.coerce.date(),
    }), body);
    const [pkg] = await db.select().from(schema.adPackages).where(and(eq(schema.adPackages.id, d.packageId), eq(schema.adPackages.active, true)));
    if (!pkg) throw notFound('Package');
    if (pkg.placement === 'featured_hotel' && business.kind !== 'hotel') throw bad('Featured hotel offers are for hotels only');
    if (pkg.placement === 'featured_hospital' && business.kind !== 'hospital') throw bad('Featured hospital services are for hospitals only');
    if (d.productId) {
      const [p] = await db.select().from(schema.products).where(and(eq(schema.products.id, d.productId), eq(schema.products.businessId, id)));
      if (!p) throw bad('Product not found in your catalogue');
    }
    if (+d.startsAt < Date.now() - 86_400_000) throw bad('Start date cannot be in the past');
    const price = pkg.prices[business.currency];
    if (!price) throw bad('Package not priced in your currency');
    const endsAt = new Date(+d.startsAt + pkg.durationDays * 86_400_000);
    return db.transaction(async (tx) => {
      const [c] = await tx.insert(schema.adCampaigns).values({ businessId: id, packageId: pkg.id, title: d.title, body: d.body, productId: d.productId, cityId: d.cityId ?? business.cityId, startsAt: d.startsAt, endsAt, status: 'pending_payment', priceMinor: price, currency: business.currency }).returning();
      const intent = await createIntent(tx, { kind: 'advertising', source: 'online', status: 'awaiting_member', payerUserId: u.id, business, currency: business.currency, originalMinor: price, description: `${pkg.name}: ${d.title}`, links: { campaignId: c.id }, ttlMinutes: 60 });
      await tx.update(schema.adCampaigns).set({ paymentIntentId: intent.id }).where(eq(schema.adCampaigns.id, c.id));
      return { campaign: c, paymentReference: intent.reference };
    });
  }

  @Perms('ads.manage') @Get('admin/advertising')
  async adminAds(@Query('status') status?: string) {
    return {
      packages: await db.select().from(schema.adPackages),
      campaigns: await db.select({ c: schema.adCampaigns, business: schema.businesses.name, pkg: schema.adPackages.name, placement: schema.adPackages.placement }).from(schema.adCampaigns)
        .innerJoin(schema.businesses, eq(schema.businesses.id, schema.adCampaigns.businessId)).innerJoin(schema.adPackages, eq(schema.adPackages.id, schema.adCampaigns.packageId))
        .where(status ? eq(schema.adCampaigns.status, status as any) : undefined).orderBy(desc(schema.adCampaigns.createdAt)).limit(300),
    };
  }

  @Perms('ads.manage') @Post('admin/advertising/:id/decision')
  async adDecision(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const d = parse(z.object({ decision: z.enum(['approve', 'reject']), note: z.string().max(500).optional() }), body);
    const [c] = await db.select().from(schema.adCampaigns).where(eq(schema.adCampaigns.id, id));
    if (!c) throw notFound('Campaign');
    if (c.status !== 'pending_approval') throw bad('Campaign is not awaiting approval');
    if (d.decision === 'reject' && !d.note) throw bad('Explain why the advertisement is rejected');
    await db.update(schema.adCampaigns).set({ status: d.decision === 'approve' ? 'approved' : 'rejected', reviewedBy: u.id, reviewNote: d.note }).where(eq(schema.adCampaigns.id, id));
    if (d.decision === 'reject' && c.paymentIntentId) {
      const [i] = await db.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.id, c.paymentIntentId));
      if (i.status === 'succeeded') await requestRefund(i, i.finalMinor, `Advertisement rejected: ${d.note}`, u, true);
    }
    await audit(u.id, `ad.${d.decision}`, 'ad_campaign', id, d);
    await notifyBusiness(c.businessId, 'finance.view', { type: 'ad_review', title: `Advertisement ${d.decision === 'approve' ? 'approved' : 'rejected'}`, body: d.decision === 'approve' ? `"${c.title}" will run from ${c.startsAt.toISOString().slice(0, 10)}.` : `"${c.title}" was rejected and refunded: ${d.note}` });
    return { ok: true };
  }

  @Perms('ads.manage') @Patch('admin/ad-packages/:id')
  async updatePackage(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const d = parse(z.object({ prices: z.record(z.string(), z.number().int().min(0)).optional(), active: z.boolean().optional(), name: z.string().optional(), durationDays: z.number().int().min(1).optional() }), body);
    const [p] = await db.update(schema.adPackages).set(d).where(eq(schema.adPackages.id, id)).returning();
    await audit(u.id, 'ad_package.updated', 'ad_package', id, d);
    return p;
  }

  /* ───── Settlements ───── */
  @Perms('settlements.manage') @Get('admin/settlements')
  async settlements(@Query('status') status?: string) {
    const rows = await db.select({ s: schema.settlements, business: schema.businesses.name }).from(schema.settlements).innerJoin(schema.businesses, eq(schema.businesses.id, schema.settlements.businessId))
      .where(status ? eq(schema.settlements.status, status as any) : undefined).orderBy(desc(schema.settlements.createdAt)).limit(300);
    const unsettled = await db.execute(sql`
      select b.id as business_id, b.name, a.currency, coalesce(sum(l.credit_minor - l.debit_minor), 0)::bigint as payable_minor,
        coalesce((select sum(net_minor) from settlements s where s.business_id = b.id and s.currency = a.currency and s.status in ('draft','approved')), 0)::bigint as reserved_minor
      from ledger_accounts a join businesses b on b.id = a.business_id left join ledger_lines l on l.account_id = a.id
      where a.code like 'LIAB:BUSINESS_PAYABLE:%' group by b.id, b.name, a.currency having coalesce(sum(l.credit_minor - l.debit_minor), 0) <> 0 order by payable_minor desc`);
    return { settlements: rows, balances: unsettled.rows };
  }

  @Perms('settlements.manage') @Post('admin/settlements/generate')
  async generate(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const d = parse(z.object({ businessId: z.string().uuid().optional(), periodEnd: z.coerce.date().default(() => new Date()) }), body);
    const targets = await db.execute<{ business_id: string; currency: string }>(sql`
      select distinct business_id, currency from payment_intents where kind in ('order','qr','hotel','appointment','service') and status in ('succeeded','partially_refunded','refunded')
      and settlement_id is null ${d.businessId ? sql`and business_id = ${d.businessId}` : sql``}`);
    const created = [];
    for (const t of targets.rows) {
      const s = await buildSettlement(t.business_id, t.currency, d.periodEnd, u.id).catch((e) => ({ error: e.message, businessId: t.business_id }));
      if (s) created.push(s);
    }
    return { created };
  }

  @Perms('settlements.manage') @Post('admin/settlements/:id/approve')
  async approve(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const [s] = await db.select().from(schema.settlements).where(eq(schema.settlements.id, id));
    if (!s || s.status !== 'draft') throw bad('Only draft settlements can be approved');
    if (s.createdBy === u.id && !hasPerm(u, 'roles.manage')) throw forbidden('Four-eyes rule: another administrator must approve this settlement');
    const [fin] = await db.select().from(schema.businessSensitive).where(eq(schema.businessSensitive.businessId, s.businessId));
    if (fin?.financialStatus !== 'verified') throw bad('The business payout details are not verified');
    await db.update(schema.settlements).set({ status: 'approved', approvedBy: u.id, approvedAt: new Date() }).where(eq(schema.settlements.id, id));
    await audit(u.id, 'settlement.approved', 'settlement', id);
    return { ok: true };
  }

  @Perms('settlements.manage') @Post('admin/settlements/:id/pay')
  async pay(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const d = parse(z.object({ payoutReference: z.string().trim().min(3).max(100), payoutMethod: z.string().trim().min(2).max(60) }), body);
    await db.transaction(async (tx) => {
      const [s] = await tx.select().from(schema.settlements).where(eq(schema.settlements.id, id)).for('update');
      if (!s || s.status !== 'approved') throw bad('Only approved settlements can be paid');
      const rate = await currentRate(s.currency, new Date(), tx);
      await postJournal(tx, `Settlement payout ${s.settlementNumber}`, 'settlement', s.id, s.currency, rate.usdPerUnit, [
        { account: 'p', debit: s.netMinor, credit: 0, spec: Accounts.businessPayable(s.businessId, s.currency) },
        { account: 'b', debit: 0, credit: s.netMinor, spec: Accounts.payoutBank(s.currency) },
      ], u.id);
      await tx.update(schema.settlements).set({ status: 'paid', paidAt: new Date(), payoutReference: d.payoutReference, payoutMethod: d.payoutMethod }).where(eq(schema.settlements.id, id));
      await audit(u.id, 'settlement.paid', 'settlement', id, d, undefined, tx);
      await notifyBusiness(s.businessId, 'finance.view', { type: 'settlement_notification', title: 'Settlement paid', body: `${formatMinor(s.netMinor, s.currency)} paid (${d.payoutReference}).`, link: `/business/${s.businessId}/settlements` }, tx);
    });
    return { ok: true };
  }

  @Perms('settlements.manage') @Post('admin/settlements/:id/cancel')
  async cancelSettlement(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await db.transaction(async (tx) => {
      const [s] = await tx.select().from(schema.settlements).where(eq(schema.settlements.id, id)).for('update');
      if (!s || !['draft', 'approved'].includes(s.status)) throw bad('Only unpaid settlements can be cancelled');
      await tx.update(schema.paymentIntents).set({ settlementId: null }).where(eq(schema.paymentIntents.settlementId, id));
      await tx.update(schema.settlements).set({ status: 'cancelled' }).where(eq(schema.settlements.id, id));
    });
    await audit(u.id, 'settlement.cancelled', 'settlement', id);
    return { ok: true };
  }

  @Get('businesses/:id/settlements')
  async businessSettlements(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const { business } = await assertBusinessAccess(u, id, 'finance.view');
    return {
      settlements: await db.select().from(schema.settlements).where(eq(schema.settlements.businessId, id)).orderBy(desc(schema.settlements.createdAt)),
      balance: { currency: business.currency, payableMinor: await payableBalance(id, business.currency), inSettlementMinor: await reservedInSettlements(id, business.currency) },
    };
  }

  @Get('settlements/:id/statement.csv')
  async statement(@CurrentUser() u: AuthUser, @Param('id') id: string, @Res() res: Response) {
    const [s] = await db.select().from(schema.settlements).where(eq(schema.settlements.id, id));
    if (!s) throw notFound('Settlement');
    if (!hasPerm(u, 'settlements.manage')) await assertBusinessAccess(u, s.businessId, 'finance.view');
    const rows = await db.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.settlementId, id)).orderBy(schema.paymentIntents.paidAt);
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      ['GAMBER settlement statement', s.settlementNumber], ['Status', s.status], ['Currency', s.currency], ['Gross', (s.grossMinor / 100).toFixed(2)], ['Commission', (s.commissionMinor / 100).toFixed(2)],
      ['Payment fees', (s.feeMinor / 100).toFixed(2)], ['Refunds', (s.refundMinor / 100).toFixed(2)], ['Net payable', (s.netMinor / 100).toFixed(2)], [],
      ['Reference', 'Kind', 'Paid at', 'Original', 'Discount', 'Paid', 'Commission', 'Fee', 'Refunded'],
      ...rows.map((i) => [i.reference, i.kind, i.paidAt?.toISOString(), i.originalMinor / 100, i.discountMinor / 100, i.finalMinor / 100, i.commissionMinor / 100, i.feeMinor / 100, i.refundedMinor / 100]),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${s.settlementNumber}.csv"`);
    res.send(lines.map((l) => l.map(esc).join(',')).join('\n'));
  }

  /* ───── Revenue dashboard (platform revenue only; never customer sales or BNPL credit) ───── */
  @Perms('revenue.view') @Get('admin/revenue')
  async revenue(@Query('from') from?: string, @Query('to') to?: string) {
    const f = from ? new Date(from) : new Date(Date.now() - 365 * 86_400_000);
    const t = to ? new Date(to) : new Date();
    if (Number.isNaN(+f) || Number.isNaN(+t)) throw bad('Invalid date range');
    const byStream = await db.execute(sql`
      select split_part(a.code, ':', 2) as stream, a.currency, sum(l.credit_minor - l.debit_minor)::bigint as amount_minor,
        sum(case when l.credit_minor > 0 then l.usd_minor else -l.usd_minor end)::bigint as usd_minor
      from ledger_lines l join ledger_accounts a on a.id = l.account_id
      where a.type = 'revenue' and l.created_at between ${f.toISOString()} and ${t.toISOString()} group by 1, 2 order by 1`);
    const monthly = await db.execute(sql`
      select to_char(date_trunc('month', l.created_at), 'YYYY-MM') as month, split_part(a.code, ':', 2) as stream,
        sum(case when l.credit_minor > 0 then l.usd_minor else -l.usd_minor end)::bigint as usd_minor
      from ledger_lines l join ledger_accounts a on a.id = l.account_id where a.type = 'revenue' and l.created_at between ${f.toISOString()} and ${t.toISOString()}
      group by 1, 2 order by 1`);
    const commissionBy = (dim: string) => db.execute(sql.raw(`
      select ${dim} as label, sum(round((pi.commission_minor - floor(pi.commission_minor * pi.refunded_minor::numeric / greatest(pi.final_minor,1))) * pi.fx_rate))::bigint as usd_minor, count(*)::int as transactions
      from payment_intents pi join businesses b on b.id = pi.business_id join cities c on c.id = b.city_id join countries co on co.id = b.country_id join categories cat on cat.id = b.category_id
      where pi.status in ('succeeded','partially_refunded','refunded') and pi.kind in ('order','qr','hotel','appointment','service')
        and pi.paid_at between '${f.toISOString()}' and '${t.toISOString()}' group by 1 order by 2 desc limit 25`));
    const volume = await db.execute(sql`
      select count(*)::int as transactions, coalesce(sum(amount_usd_minor),0)::bigint as gross_sales_usd_minor
      from payment_intents where status in ('succeeded','partially_refunded','refunded') and kind in ('order','qr','hotel','appointment','service') and paid_at between ${f.toISOString()} and ${t.toISOString()}`);
    const totalUsd = byStream.rows.reduce((s: number, r: any) => s + Number(r.usd_minor), 0);
    return {
      from: f, to: t, totalRevenueUsdMinor: totalUsd, byStream: byStream.rows, monthly: monthly.rows,
      commissionByCountry: (await commissionBy('co.name')).rows, commissionByCity: (await commissionBy('c.name')).rows,
      commissionByCategory: (await commissionBy('cat.name')).rows, commissionByBusiness: (await commissionBy('b.name')).rows,
      note: 'Platform revenue = commission + subscription + advertising income recognised in the ledger. Customer sales volume is shown separately and is not revenue.',
      salesVolume: volume.rows[0],
    };
  }

  /* ───── Business analytics ───── */
  @Get('businesses/:id/analytics')
  async analytics(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const { business } = await assertBusinessAccess(u, id, 'reports.view');
    const kinds = sql`kind in ('order','qr','hotel','appointment','service')`;
    const sums = await db.execute(sql`
      select
        coalesce(sum(final_minor - refunded_minor), 0)::bigint as total_sales,
        coalesce(sum(final_minor - refunded_minor) filter (where paid_at >= date_trunc('day', now())), 0)::bigint as today,
        coalesce(sum(final_minor - refunded_minor) filter (where paid_at >= now() - interval '7 days'), 0)::bigint as week,
        coalesce(sum(final_minor - refunded_minor) filter (where paid_at >= date_trunc('month', now())), 0)::bigint as month,
        count(*)::int as transactions, coalesce(sum(discount_minor), 0)::bigint as discounts_given,
        coalesce(sum(commission_minor - floor(commission_minor * refunded_minor::numeric / greatest(final_minor,1))), 0)::bigint as commission,
        coalesce(sum(fee_minor), 0)::bigint as fees,
        count(*) filter (where membership_level = 'vip')::int as vip_transactions
      from payment_intents where business_id = ${id} and ${kinds} and status in ('succeeded','partially_refunded','refunded') and currency = ${business.currency}`);
    const daily = await db.execute(sql`
      select to_char(d, 'YYYY-MM-DD') as day, coalesce((select sum(final_minor - refunded_minor) from payment_intents where business_id = ${id} and ${kinds}
        and status in ('succeeded','partially_refunded','refunded') and paid_at >= d and paid_at < d + interval '1 day'), 0)::bigint as sales
      from generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') d`);
    const topProducts = await db.execute(sql`
      select oi.name, sum(oi.quantity)::int as qty, sum(oi.line_total_minor)::bigint as revenue from order_items oi join orders o on o.id = oi.order_id
      where o.business_id = ${id} and o.status in ('paid','processing','ready','completed') group by oi.name order by revenue desc limit 5`);
    const counts = await db.execute(sql`
      select (select count(*) from products where business_id = ${id} and status <> 'archived')::int as products,
        (select count(*) from services where business_id = ${id} and status <> 'archived')::int as services,
        (select count(*) from orders where business_id = ${id} and status in ('paid','processing','ready'))::int as active_orders,
        (select count(*) from appointments where business_id = ${id} and appointment_date >= current_date and status = 'confirmed')::int as upcoming_appointments,
        (select count(*) from reservations where business_id = ${id} and status in ('pending','confirmed'))::int as upcoming_reservations,
        (select count(*) from service_bookings where business_id = ${id} and status in ('pending','confirmed'))::int as open_bookings`);
    const bySource = await db.execute(sql`select source, count(*)::int as n, coalesce(sum(final_minor),0)::bigint as amount from payment_intents where business_id = ${id} and ${kinds} and status in ('succeeded','partially_refunded','refunded') group by source`);
    return {
      currency: business.currency, ...sums.rows[0], ...counts.rows[0], daily: daily.rows, topProducts: topProducts.rows, bySource: bySource.rows,
      balance: { payableMinor: await payableBalance(id, business.currency), inSettlementMinor: await reservedInSettlements(id, business.currency) },
      settlements: await db.select().from(schema.settlements).where(eq(schema.settlements.businessId, id)).orderBy(desc(schema.settlements.createdAt)).limit(5),
    };
  }
}
