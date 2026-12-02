/**
 * Phase 4: payments.
 *
 * Lifecycle: awaiting_business → awaiting_member → pending_provider → succeeded | failed | expired | cancelled
 *            succeeded → partially_refunded | refunded
 *
 * Guarantees
 *  - Amounts, discounts and commissions are computed on the server only.
 *  - An intent is single-use (row lock + state machine) → no duplicate charges; idempotency keys on pay requests.
 *  - Success is ONLY recorded from a signature-verified provider callback (or the internal BNPL ledger), never from
 *    the client. Callbacks are de-duplicated by provider event id (replay protection) and amount/currency-checked.
 *  - Every success/refund posts a balanced double-entry journal (DB-enforced).
 */
import { Body, Controller, ForbiddenException, Get, Headers, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { and, count, desc, eq, gte, inArray, lt, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import QRCode from 'qrcode';
import { db, schema, type DbOrTx, type Tx } from '../db/db';
import type { IntentKind } from '../db/schema';
import { CurrentUser, Perms, Public, hasPerm, type AuthUser } from '../common/auth';
import { bad, conflict, forbidden, ipOf, notFound, paged, parse, zMoneyMajor, zPage } from '../common/http';
import { randomCode, sign, verifySecret, verifySignature } from '../common/crypto';
import { bpsOf } from '../common/money';
import { config, demoFeatures } from '../config';
import { Accounts, audit, currentRate, getSettings, postJournal } from '../core/core';
import { notify, notifyAdmins, notifyBusiness } from '../core/notify';
import { purchasePosting, refundPosting, type PostingLine } from '../domain/rules';
import { ADAPTERS, adapterFor, signSandbox } from './gateways';
import { assertBusinessAccess, activeMembership, type BusinessRow } from './access';
import { checkVipEligibility, commissionFor, quote } from './pricing';
import { parseBusinessQr } from './businesses';

export type Intent = typeof schema.paymentIntents.$inferSelect;
type After = (() => Promise<unknown>)[];

export const MARKET_KINDS: IntentKind[] = ['order', 'qr', 'hotel', 'appointment', 'service'];

/* ───────────────────────── Hooks (other modules react to payment outcomes) ───────────────────────── */
interface IntentHooks {
  onSuccess?: (tx: Tx, intent: Intent, after: After) => Promise<void>;
  onClosed?: (tx: Tx, intent: Intent, reason: 'failed' | 'expired' | 'cancelled') => Promise<void>;
  onRefund?: (tx: Tx, intent: Intent, amountMinor: number, full: boolean) => Promise<void>;
}
const hooks: Partial<Record<IntentKind, IntentHooks>> = {};
export function registerIntentHooks(kind: IntentKind, h: IntentHooks) { hooks[kind] = h; }

type BnplHandler = {
  draw: (tx: Tx, intent: Intent, userId: string) => Promise<void>;
  refund: (tx: Tx, intent: Intent, amountMinor: number) => Promise<void>;
};
let bnplHandler: BnplHandler | null = null;
export function setBnplHandler(h: BnplHandler) { bnplHandler = h; }

/* ───────────────────────── Intent creation & pricing ───────────────────────── */
export interface CreateIntentInput {
  kind: IntentKind; source: 'online' | 'qr_static' | 'qr_dynamic' | 'internal'; status: 'awaiting_member' | 'awaiting_business';
  payerUserId: string | null; business: BusinessRow | null; currency: string; originalMinor: number;
  discountMinor?: number; discountBps?: number; ruleIds?: string[]; level?: string | null; description: string;
  links?: Partial<Pick<Intent, 'orderId' | 'reservationId' | 'subscriptionId' | 'campaignId' | 'bnplAccountId' | 'appointmentId'>>;
  createdBy?: string | null; ttlMinutes?: number;
}

export async function createIntent(conn: DbOrTx, p: CreateIntentInput) {
  if (!Number.isSafeInteger(p.originalMinor) || p.originalMinor <= 0) throw bad('Amount must be greater than zero');
  const discountMinor = p.discountMinor ?? 0;
  const finalMinor = p.originalMinor - discountMinor;
  const rate = await currentRate(p.currency, new Date(), conn);
  const commission = p.business && MARKET_KINDS.includes(p.kind) ? await commissionFor(conn, p.business, p.kind) : { bps: 0 };
  const ttl = p.ttlMinutes ?? (await getSettings(conn)).payment_intent_ttl_minutes;
  const [intent] = await conn.insert(schema.paymentIntents).values({
    reference: `PAY-${randomCode(10)}`, kind: p.kind, source: p.source, status: p.status, payerUserId: p.payerUserId, businessId: p.business?.id ?? null,
    currency: p.currency, originalMinor: p.originalMinor, discountMinor, finalMinor, discountBps: p.discountBps ?? 0, discountRuleIds: p.ruleIds ?? [],
    membershipLevel: p.level ?? null, fxRate: rate.usdPerUnit, amountUsdMinor: Math.round(finalMinor * Number(rate.usdPerUnit)),
    commissionBps: commission.bps, commissionMinor: bpsOf(finalMinor, commission.bps), description: p.description,
    expiresAt: new Date(Date.now() + ttl * 60_000), createdBy: p.createdBy ?? null, ...(p.links ?? {}),
  }).returning();
  return intent;
}

/** Re-prices an intent for the member who will pay it (dynamic QR / static QR). */
async function priceForMember(tx: Tx, intent: Intent, userId: string) {
  const [business] = await tx.select().from(schema.businesses).where(eq(schema.businesses.id, intent.businessId!));
  const q = await quote(tx, userId, business, [{ amountMinor: intent.originalMinor }]);
  const commission = await commissionFor(tx, business, intent.kind);
  const [updated] = await tx.update(schema.paymentIntents).set({
    payerUserId: userId, discountMinor: q.discountMinor, finalMinor: q.finalMinor, discountBps: q.bps, discountRuleIds: q.ruleIds, membershipLevel: q.level,
    amountUsdMinor: Math.round(q.finalMinor * Number(intent.fxRate ?? 1)), commissionBps: commission.bps, commissionMinor: bpsOf(q.finalMinor, commission.bps), updatedAt: new Date(),
  }).where(eq(schema.paymentIntents.id, intent.id)).returning();
  return updated;
}

export function dynamicQrPayload(i: Intent) {
  const exp = Math.floor(i.expiresAt.getTime() / 1000);
  return `GAMBER:P:${i.reference}:${exp}:${sign(`P|${i.reference}|${exp}`)}`;
}

/* ───────────────────────── Settlement of a successful payment ───────────────────────── */
async function providerFeeBps(conn: DbOrTx, provider: string) {
  if (provider === 'bnpl') return 0;
  const [p] = await conn.select().from(schema.paymentProviders).where(eq(schema.paymentProviders.code, provider));
  return provider === 'sandbox' ? 0 : p?.feeBps ?? 0;
}

export async function markSucceeded(tx: Tx, intent: Intent, provider: string, after: After) {
  const feeMinor = bpsOf(intent.finalMinor, await providerFeeBps(tx, provider));
  const [i] = await tx.update(schema.paymentIntents).set({ status: 'succeeded', paidAt: new Date(), feeMinor, provider, updatedAt: new Date() })
    .where(eq(schema.paymentIntents.id, intent.id)).returning();
  const cur = i.currency;
  const funding = provider === 'bnpl' ? Accounts.bnplReceivable(cur) : Accounts.providerClearing(provider, cur);
  const fees = Accounts.feesPayable(provider, cur);
  let lines: (PostingLine & { spec: any })[];
  if (MARKET_KINDS.includes(i.kind)) {
    const specs = { [funding.code]: funding, [fees.code]: fees, payable: Accounts.businessPayable(i.businessId!, cur), revenue: Accounts.commissionRevenue(cur) };
    lines = purchasePosting({ finalMinor: i.finalMinor, commissionMinor: i.commissionMinor, feeMinor, fundingAccount: funding.code, payableAccount: 'payable', revenueAccount: 'revenue', feeAccount: fees.code })
      .map((l) => ({ ...l, spec: (specs as any)[l.account] }));
  } else {
    const credit = i.kind === 'subscription' ? Accounts.subscriptionRevenue(cur) : i.kind === 'advertising' ? Accounts.advertisingRevenue(cur) : Accounts.bnplReceivable(cur);
    const expense = { code: `EXP:PROVIDER_FEES:${cur}`, name: `Provider fees expense (${cur})`, type: 'expense' as const, currency: cur };
    lines = [
      { account: 'f', debit: i.finalMinor, credit: 0, spec: funding }, { account: 'e', debit: feeMinor, credit: 0, spec: expense },
      { account: 'c', debit: 0, credit: i.finalMinor, spec: credit }, { account: 'p', debit: 0, credit: feeMinor, spec: fees },
    ];
  }
  await postJournal(tx, `${i.kind} payment ${i.reference}`, 'payment_intent', i.id, cur, i.fxRate ?? '1', lines);

  if (i.discountMinor > 0 && i.payerUserId && i.discountRuleIds.length) {
    const share = Math.floor(i.discountMinor / i.discountRuleIds.length);
    for (const [n, ruleId] of i.discountRuleIds.entries()) {
      const savings = n === 0 ? i.discountMinor - share * (i.discountRuleIds.length - 1) : share;
      await tx.insert(schema.discountUsages).values({ ruleId, paymentIntentId: i.id, userId: i.payerUserId, savingsMinor: savings, currency: cur, savingsUsdMinor: Math.round(savings * Number(i.fxRate ?? 1)) });
    }
  }
  const receipt = await createReceipt(tx, i, provider);
  await hooks[i.kind]?.onSuccess?.(tx, i, after);
  await audit(i.payerUserId, 'payment.succeeded', 'payment_intent', i.id, { reference: i.reference, provider, finalMinor: i.finalMinor, currency: cur }, undefined, tx);

  after.push(async () => {
    if (i.payerUserId) {
      await notify(i.payerUserId, { type: 'payment_confirmation', title: 'Payment confirmed', body: `${cur} ${(i.finalMinor / 100).toFixed(2)} paid${i.discountMinor ? ` – you saved ${cur} ${(i.discountMinor / 100).toFixed(2)}` : ''}. Receipt ${receipt.receiptNumber}.`, link: `/member/receipts/${receipt.receiptNumber}` });
      if (i.discountMinor > 0) await notify(i.payerUserId, { type: 'discount_applied', title: 'Membership discount applied', body: `${(i.discountBps / 100).toFixed(2)}% GAMBER ${i.membershipLevel?.toUpperCase()} discount applied.` });
    }
    if (i.businessId && MARKET_KINDS.includes(i.kind)) await notifyBusiness(i.businessId, 'reports.view', { type: 'new_payment', title: 'Payment received', body: `${cur} ${(i.finalMinor / 100).toFixed(2)} via GAMBER (${i.reference}).`, link: `/business/${i.businessId}/transactions` });
    if (i.payerUserId && MARKET_KINDS.includes(i.kind)) await checkVipEligibility(i.payerUserId);
  });
  return i;
}

async function createReceipt(tx: Tx, i: Intent, provider: string) {
  const [b] = i.businessId ? await tx.select().from(schema.businesses).where(eq(schema.businesses.id, i.businessId)) : [null];
  const [p] = i.payerUserId ? await tx.select({ memberNumber: schema.memberProfiles.memberNumber, name: schema.users.fullName }).from(schema.users)
    .leftJoin(schema.memberProfiles, eq(schema.memberProfiles.userId, schema.users.id)).where(eq(schema.users.id, i.payerUserId)) : [null];
  const d = new Date();
  const receiptNumber = `RCPT-${d.toISOString().slice(0, 10).replace(/-/g, '')}-${randomCode(6)}`;
  const [r] = await tx.insert(schema.receipts).values({
    receiptNumber, intentId: i.id, userId: i.payerUserId, businessId: i.businessId,
    data: {
      transactionId: i.reference, receiptNumber, memberId: p?.memberNumber ?? null, memberName: p?.name ?? null,
      business: b ? { name: b.name, code: b.code, address: b.address } : { name: 'GAMBER', code: 'PLATFORM', address: '' },
      kind: i.kind, description: i.description, currency: i.currency, originalMinor: i.originalMinor, discountMinor: i.discountMinor, discountBps: i.discountBps,
      finalMinor: i.finalMinor, membershipLevel: i.membershipLevel, paymentMethod: provider === 'bnpl' ? 'GAMBER VIP Credit (BNPL)' : ADAPTERS[provider]?.label ?? provider,
      sandbox: provider === 'sandbox', fxRate: i.fxRate, amountUsdMinor: i.amountUsdMinor, paidAt: (i.paidAt ?? d).toISOString(), status: 'PAID',
    },
  }).returning();
  return r;
}

async function closeIntent(tx: Tx, intent: Intent, status: 'failed' | 'expired' | 'cancelled', reason?: string) {
  await tx.update(schema.paymentIntents).set({ status, failureReason: reason ?? null, updatedAt: new Date() }).where(eq(schema.paymentIntents.id, intent.id));
  await hooks[intent.kind]?.onClosed?.(tx, intent, status);
}
export async function cancelIntent(tx: Tx, intentId: string, reason: string) {
  const [i] = await tx.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.id, intentId)).for('update');
  if (i && ['awaiting_business', 'awaiting_member'].includes(i.status)) await closeIntent(tx, i, 'cancelled', reason);
}

/* ───────────────────────── Callback processing (shared by HTTP and sandbox simulation) ───────────────────────── */
export async function handleCallback(provider: string, payload: any, signature: string | undefined) {
  const adapter = adapterFor(provider);
  if (!adapter) throw notFound('Provider');
  const r = adapter.parseCallback(payload, signature);
  const eventId = r.eventId || `missing-${randomCode(12)}`;
  const [cb] = await db.insert(schema.paymentCallbacks).values({ provider, providerEventId: eventId, signatureValid: r.valid, payload: payload ?? {} }).onConflictDoNothing().returning();
  if (!cb) return { result: 'duplicate' }; // replayed callback: ignored
  const finish = async (result: string, intentId?: string) => {
    await db.update(schema.paymentCallbacks).set({ result, intentId: intentId ?? null }).where(eq(schema.paymentCallbacks.id, cb.id));
    if (['invalid_signature', 'amount_mismatch', 'reference_mismatch', 'late_success'].includes(result)) {
      await notifyAdmins('payments.view', { type: 'admin_suspicious_transaction', title: 'Suspicious payment callback', body: `${provider} callback ${eventId}: ${result}.`, link: '/admin/payments?suspicious=1' });
    }
    return { result };
  };
  if (!r.valid) return finish('invalid_signature');
  const after: After = [];
  const outcome = await db.transaction(async (tx) => {
    const [i] = await tx.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.reference, r.reference)).for('update');
    if (!i) return { result: 'unknown_reference' };
    if (i.providerRef !== r.providerRef || i.provider !== provider) return { result: 'reference_mismatch', id: i.id };
    if (i.status === 'succeeded' || i.status === 'refunded' || i.status === 'partially_refunded') return { result: 'already_processed', id: i.id };
    if (i.status !== 'pending_provider') return { result: r.status === 'succeeded' ? 'late_success' : 'ignored', id: i.id };
    if (r.status === 'succeeded') {
      if (r.amountMinor !== i.finalMinor || r.currency !== i.currency) {
        await closeIntent(tx, i, 'failed', 'Provider amount/currency mismatch');
        return { result: 'amount_mismatch', id: i.id };
      }
      await tx.insert(schema.paymentAttempts).values({ intentId: i.id, provider, method: i.method ?? provider, status: 'succeeded', providerRef: r.providerRef, response: { eventId } });
      await markSucceeded(tx, i, provider, after);
      return { result: 'succeeded', id: i.id };
    }
    await tx.insert(schema.paymentAttempts).values({ intentId: i.id, provider, method: i.method ?? provider, status: 'failed', providerRef: r.providerRef, response: { eventId, reason: r.reason } });
    await closeIntent(tx, i, 'failed', r.reason ?? 'Declined by provider');
    return { result: 'failed', id: i.id };
  });
  for (const fn of after) await fn().catch(() => undefined);
  return finish(outcome.result, outcome.id);
}

/* ───────────────────────── Refunds ───────────────────────── */
export async function processRefund(refundId: string, actorId: string) {
  const after: After = [];
  await db.transaction(async (tx) => {
    const [rf] = await tx.select().from(schema.refunds).where(eq(schema.refunds.id, refundId)).for('update');
    if (!rf || rf.status !== 'requested') throw bad('Refund is not pending');
    const [i] = await tx.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.id, rf.intentId)).for('update');
    if (!['succeeded', 'partially_refunded'].includes(i.status)) throw bad('Only settled payments can be refunded');
    const remaining = i.finalMinor - i.refundedMinor;
    if (rf.amountMinor > remaining) throw bad('Refund exceeds the refundable amount');
    if (i.provider === 'bnpl') await bnplHandler?.refund(tx, i, rf.amountMinor);
    else {
      const adapter = adapterFor(i.provider!);
      if (!adapter?.configured()) throw bad(`Refunds through ${i.provider} are not available`);
      await adapter.refund(i.providerRef!, rf.amountMinor, i.currency);
    }
    const cur = i.currency;
    const funding = i.provider === 'bnpl' ? Accounts.bnplReceivable(cur) : Accounts.providerClearing(i.provider!, cur);
    const fees = Accounts.feesPayable(i.provider!, cur);
    let lines: (PostingLine & { spec: any })[];
    if (MARKET_KINDS.includes(i.kind)) {
      const specs: any = { [funding.code]: funding, [fees.code]: fees, payable: Accounts.businessPayable(i.businessId!, cur), revenue: Accounts.commissionRevenue(cur) };
      lines = refundPosting({ refundMinor: rf.amountMinor, finalMinor: i.finalMinor, commissionMinor: i.commissionMinor, feeMinor: i.feeMinor, fundingAccount: funding.code, payableAccount: 'payable', revenueAccount: 'revenue', feeAccount: fees.code })
        .map((l) => ({ ...l, spec: specs[l.account] }));
    } else {
      const rev = i.kind === 'subscription' ? Accounts.subscriptionRevenue(cur) : Accounts.advertisingRevenue(cur);
      lines = [{ account: 'r', debit: rf.amountMinor, credit: 0, spec: rev }, { account: 'f', debit: 0, credit: rf.amountMinor, spec: funding }];
    }
    await postJournal(tx, `Refund ${i.reference}`, 'refund', rf.id, cur, i.fxRate ?? '1', lines, actorId);
    const refunded = i.refundedMinor + rf.amountMinor;
    const full = refunded === i.finalMinor;
    await tx.update(schema.paymentIntents).set({ refundedMinor: refunded, status: full ? 'refunded' : 'partially_refunded', updatedAt: new Date() }).where(eq(schema.paymentIntents.id, i.id));
    await tx.update(schema.refunds).set({ status: 'processed', decidedBy: actorId, decidedAt: new Date() }).where(eq(schema.refunds.id, rf.id));
    await hooks[i.kind]?.onRefund?.(tx, i, rf.amountMinor, full);
    await audit(actorId, 'payment.refunded', 'payment_intent', i.id, { refundId: rf.id, amountMinor: rf.amountMinor }, undefined, tx);
    after.push(async () => {
      if (i.payerUserId) await notify(i.payerUserId, { type: 'refund', title: 'Refund processed', body: `${cur} ${(rf.amountMinor / 100).toFixed(2)} refunded for ${i.reference}.` });
      if (i.businessId) await notifyBusiness(i.businessId, 'reports.view', { type: 'refund_notification', title: 'Refund processed', body: `${cur} ${(rf.amountMinor / 100).toFixed(2)} refunded on ${i.reference}.` });
    });
  });
  for (const fn of after) await fn().catch(() => undefined);
}

export async function requestRefund(intent: Intent, amountMinor: number, reason: string, actor: AuthUser, autoProcess: boolean) {
  const pending = await db.select().from(schema.refunds).where(and(eq(schema.refunds.intentId, intent.id), eq(schema.refunds.status, 'requested')));
  if (pending.length) throw conflict('A refund request is already pending for this payment');
  if (amountMinor <= 0 || amountMinor > intent.finalMinor - intent.refundedMinor) throw bad('Invalid refund amount');
  const [rf] = await db.insert(schema.refunds).values({ intentId: intent.id, amountMinor, reason, requestedBy: actor.id }).returning();
  await audit(actor.id, 'refund.requested', 'payment_intent', intent.id, { refundId: rf.id, amountMinor, reason });
  if (autoProcess) await processRefund(rf.id, actor.id);
  else await notifyAdmins('payments.refund', { type: 'admin_refund_request', title: 'Refund requested', body: `${intent.reference}: ${intent.currency} ${(amountMinor / 100).toFixed(2)} – ${reason}`, link: '/admin/payments?tab=refunds' });
  return rf;
}

/* ───────────────────────── Expiry job ───────────────────────── */
export async function expireIntents() {
  const due = await db.select({ id: schema.paymentIntents.id }).from(schema.paymentIntents)
    .where(and(inArray(schema.paymentIntents.status, ['awaiting_business', 'awaiting_member', 'pending_provider']), lt(schema.paymentIntents.expiresAt, new Date()))).limit(500);
  for (const { id } of due) {
    await db.transaction(async (tx) => {
      const [i] = await tx.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.id, id)).for('update');
      if (i && ['awaiting_business', 'awaiting_member', 'pending_provider'].includes(i.status) && i.expiresAt < new Date()) await closeIntent(tx, i, 'expired', 'Payment window expired');
    });
  }
  return { expired: due.length };
}

/* ───────────────────────── Serialisation ───────────────────────── */
async function present(i: Intent) {
  const [b] = i.businessId ? await db.select({ id: schema.businesses.id, name: schema.businesses.name, code: schema.businesses.code, address: schema.businesses.address, cityId: schema.businesses.cityId, logoFileId: schema.businesses.logoFileId }).from(schema.businesses).where(eq(schema.businesses.id, i.businessId)) : [null];
  const [r] = await db.select({ receiptNumber: schema.receipts.receiptNumber }).from(schema.receipts).where(eq(schema.receipts.intentId, i.id));
  const { idempotencyKey, ...rest } = i;
  return { ...rest, business: b ?? null, receiptNumber: r?.receiptNumber ?? null, sandbox: i.provider === 'sandbox' };
}

async function availableMethods(intent: Intent, userId: string) {
  const [biz] = intent.businessId ? await db.select().from(schema.businesses).where(eq(schema.businesses.id, intent.businessId)) : [null];
  const [country] = biz ? await db.select().from(schema.countries).where(eq(schema.countries.id, biz.countryId)) : [null];
  const providers = await db.select().from(schema.paymentProviders);
  const methods = providers.map((p) => {
    const adapter = ADAPTERS[p.code];
    const countryOk = !adapter?.countries || !country || adapter.countries.includes(country.code);
    const modeOk = p.code === 'sandbox' ? (country?.paymentsMode ?? 'sandbox') === 'sandbox' : config.ALLOW_LIVE_FINANCIAL_SERVICES && country?.paymentsMode === 'live';
    const available = !!adapter && p.enabled && adapter.configured() && countryOk && modeOk;
    return { code: p.code, name: p.name, available, requiresPhone: adapter?.requiresPhone ?? false, reason: available ? null : !countryOk ? 'Not offered in this country' : !p.enabled || !adapter?.configured() ? 'Awaiting provider activation' : 'Not live in this country' };
  }).filter((m) => m.available || (m.code !== 'sandbox' && (!ADAPTERS[m.code]?.countries || !country || ADAPTERS[m.code]!.countries!.includes(country.code))));
  const m = await activeMembership(userId);
  if (MARKET_KINDS.includes(intent.kind) && m?.level === 'vip') {
    const [acct] = await db.select().from(schema.bnplAccounts).where(eq(schema.bnplAccounts.userId, userId));
    const bnplOk = !!acct && acct.status === 'active' && !!country && country.bnplMode !== 'disabled';
    methods.push({ code: 'bnpl', name: 'GAMBER VIP Credit (Buy Now Pay Later)', available: bnplOk, requiresPhone: false, reason: bnplOk ? null : !acct ? 'Apply for VIP Credit first' : acct.status !== 'active' ? `Credit account ${acct.status}` : 'Not available in this country yet' });
  }
  return methods;
}

/* ───────────────────────── Controller ───────────────────────── */
const PaySchema = z.object({
  method: z.string().min(2).max(30),
  pin: z.string().regex(/^\d{4,6}$/, 'Enter your 4–6 digit PIN'),
  idempotencyKey: z.string().min(8).max(80),
  phone: z.string().regex(/^\+?\d{7,15}$/).optional(),
});

@Controller()
export class PaymentsController {
  /* ── Scanning ── */
  @Post('qr/resolve') @HttpCode(200)
  async resolve(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const d = parse(z.object({ payload: z.string().max(300) }), body);
    const payload = d.payload.trim();
    if (payload.startsWith('GAMBER:B:')) {
      const parsed = parseBusinessQr(payload);
      if (!parsed) throw bad('This QR code is not a valid GAMBER code');
      const [b] = await db.select().from(schema.businesses).where(eq(schema.businesses.code, parsed.code));
      if (!b || b.status !== 'approved') throw bad('This business is not currently accepting GAMBER payments');
      if (b.qrVersion !== parsed.version) throw bad('This QR code has been replaced by the business. Ask for the current code.');
      const [city] = await db.select().from(schema.cities).where(eq(schema.cities.id, b.cityId));
      const q = await quote(db, u.id, b, [{ amountMinor: 10_000 }]);
      return { type: 'business', business: { id: b.id, name: b.name, code: b.code, address: b.address, city: city.name, currency: b.currency, logoFileId: b.logoFileId, verified: true }, memberLevel: q.level, discountBps: q.bps };
    }
    if (payload.startsWith('GAMBER:P:')) {
      const m = /^GAMBER:P:(PAY-[A-Z0-9]+):(\d+):([A-Za-z0-9_-]+)$/.exec(payload);
      if (!m || !verifySignature(`P|${m[1]}|${m[2]}`, m[3])) throw bad('This payment code is invalid');
      if (Number(m[2]) * 1000 < Date.now()) throw bad('This payment request has expired. Ask the cashier for a new one.');
      return { type: 'payment', ...(await this.claim(u, m[1])) };
    }
    if (payload.startsWith('GAMBER:M:')) throw bad('This is a membership card, not a payment code');
    throw bad('Not a GAMBER QR code');
  }

  /** Member takes ownership of a dynamic payment request; discount is priced for their verified level. */
  @Post('payments/:ref/claim') @HttpCode(200)
  async claim(@CurrentUser() u: AuthUser, @Param('ref') ref: string) {
    await activeMembershipOrThrow(u.id);
    const intent = await db.transaction(async (tx) => {
      const [i] = await tx.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.reference, ref)).for('update');
      if (!i) throw notFound('Payment request');
      if (i.payerUserId && i.payerUserId !== u.id) throw conflict('This payment request belongs to another customer');
      if (i.status !== 'awaiting_member' || i.expiresAt < new Date()) throw bad(`This payment request is ${i.status === 'awaiting_member' ? 'expired' : i.status.replace('_', ' ')}`);
      return i.source === 'qr_dynamic' && !i.payerUserId ? priceForMember(tx, i, u.id) : i;
    });
    return { intent: await present(intent), methods: await availableMethods(intent, u.id) };
  }

  /** Static QR: member enters the amount; the business must confirm it before the member can pay. */
  @Post('qr/static/intents')
  async staticIntent(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const d = parse(z.object({ payload: z.string().max(300), amount: zMoneyMajor, note: z.string().max(200).optional() }), body);
    await activeMembershipOrThrow(u.id);
    const parsed = parseBusinessQr(d.payload);
    if (!parsed) throw bad('Invalid QR code');
    const [b] = await db.select().from(schema.businesses).where(eq(schema.businesses.code, parsed.code));
    if (!b || b.status !== 'approved' || b.qrVersion !== parsed.version) throw bad('This QR code is not valid for payments');
    const intent = await db.transaction(async (tx) => {
      const q = await quote(tx, u.id, b, [{ amountMinor: d.amount }]);
      return createIntent(tx, { kind: 'qr', source: 'qr_static', status: 'awaiting_business', payerUserId: u.id, business: b, currency: b.currency, originalMinor: d.amount, discountMinor: q.discountMinor, discountBps: q.bps, ruleIds: q.ruleIds, level: q.level, description: d.note || `In-store payment at ${b.name}` });
    });
    await notifyBusiness(b.id, 'pos.charge', { type: 'static_qr_confirm', title: 'Confirm customer amount', body: `A member entered ${b.currency} ${(d.amount / 100).toFixed(2)}. Confirm it at the till.`, link: `/business/${b.id}/qr` });
    return present(intent);
  }

  @Get('payments/:ref')
  async get(@CurrentUser() u: AuthUser, @Param('ref') ref: string) {
    const [i] = await db.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.reference, ref));
    if (!i) throw notFound('Payment');
    if (i.payerUserId !== u.id && !hasPerm(u, 'payments.view')) {
      if (!i.businessId) throw forbidden();
      await assertBusinessAccess(u, i.businessId, 'pos.charge').catch(() => assertBusinessAccess(u, i.businessId!, 'reports.view'));
    }
    const out: any = await present(i);
    if (i.payerUserId === u.id && ['awaiting_member'].includes(i.status)) out.methods = await availableMethods(i, u.id);
    if (i.source === 'qr_dynamic' && i.status === 'awaiting_member' && i.payerUserId !== u.id) out.qrPayload = dynamicQrPayload(i);
    if (i.payerUserId !== u.id && !hasPerm(u, 'payments.view')) { out.claimed = !!i.payerUserId; delete out.payerUserId; }
    return out;
  }

  @Post('payments/:ref/pay') @HttpCode(200) @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async pay(@CurrentUser() u: AuthUser, @Param('ref') ref: string, @Body() body: unknown, @Req() req: Request) {
    const d = parse(PaySchema, body);
    const recentFails = await db.select({ n: count() }).from(schema.auditLogs)
      .where(and(eq(schema.auditLogs.actorId, u.id), eq(schema.auditLogs.action, 'payment.pin_failed'), gte(schema.auditLogs.createdAt, new Date(Date.now() - 15 * 60_000))));
    if (recentFails[0].n >= 5) throw new ForbiddenException('Too many incorrect PIN attempts. Try again in 15 minutes.');
    const [usr] = await db.select().from(schema.users).where(eq(schema.users.id, u.id));
    if (!usr.pinHash) throw bad('Set a payment PIN in Profile & Settings first');
    if (!(await verifySecret(d.pin, usr.pinHash))) {
      await audit(u.id, 'payment.pin_failed', 'payment_intent', ref, {}, ipOf(req));
      throw bad('Incorrect PIN');
    }
    await activeMembershipOrThrow(u.id, true);

    // Phase 1 (locked): validate state and reserve the intent for this method.
    const after: After = [];
    const prepared = await db.transaction(async (tx) => {
      const [i] = await tx.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.reference, ref)).for('update');
      if (!i) throw notFound('Payment');
      if (i.payerUserId !== u.id) throw forbidden('This payment is not assigned to you');
      if (i.idempotencyKey === d.idempotencyKey) return { replay: true, intent: i };
      if (i.status !== 'awaiting_member') throw conflict(`This payment is ${i.status.replace(/_/g, ' ')}`);
      if (i.expiresAt < new Date()) { await closeIntent(tx, i, 'expired'); throw bad('This payment has expired'); }
      if (i.businessId) {
        const [b] = await tx.select().from(schema.businesses).where(eq(schema.businesses.id, i.businessId));
        if (MARKET_KINDS.includes(i.kind) && b.status !== 'approved') throw bad('This business cannot accept payments right now');
      }
      const methods = await availableMethods(i, u.id);
      const m = methods.find((x) => x.code === d.method);
      if (!m?.available) throw bad(m?.reason ?? 'This payment method is not available');
      if (m.requiresPhone && !d.phone) throw bad('Enter the mobile money number to charge');
      const [upd] = await tx.update(schema.paymentIntents).set({ status: 'pending_provider', provider: d.method, method: d.method, idempotencyKey: d.idempotencyKey, updatedAt: new Date() })
        .where(eq(schema.paymentIntents.id, i.id)).returning();
      if (d.method === 'bnpl') {
        if (!bnplHandler) throw bad('VIP Credit is unavailable');
        await bnplHandler.draw(tx, upd, u.id);
        await tx.insert(schema.paymentAttempts).values({ intentId: i.id, provider: 'bnpl', method: 'bnpl', status: 'succeeded' });
        const done = await markSucceeded(tx, upd, 'bnpl', after);
        return { replay: false, intent: done, done: true };
      }
      return { replay: false, intent: upd, done: false };
    });
    for (const fn of after) await fn().catch(() => undefined);
    if (prepared.replay || prepared.done) return { intent: await present(prepared.intent) };

    // Phase 2 (outside the lock): ask the provider to start the payment.
    const i = prepared.intent;
    const adapter = adapterFor(d.method)!;
    try {
      const r = await adapter.initiate({ reference: i.reference, amountMinor: i.finalMinor, currency: i.currency, phone: d.phone, description: i.description ?? 'GAMBER payment' });
      await db.update(schema.paymentIntents).set({ providerRef: r.providerRef }).where(eq(schema.paymentIntents.id, i.id));
      await db.insert(schema.paymentAttempts).values({ intentId: i.id, provider: d.method, method: d.method, status: 'pending', providerRef: r.providerRef, request: { phone: d.phone ? `***${d.phone.slice(-3)}` : null }, response: { instructions: r.instructions } });
      const [fresh] = await db.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.id, i.id));
      return { intent: await present(fresh), instructions: r.instructions };
    } catch (e: any) {
      await db.transaction(async (tx) => {
        const [cur] = await tx.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.id, i.id)).for('update');
        await tx.insert(schema.paymentAttempts).values({ intentId: i.id, provider: d.method, method: d.method, status: 'failed', response: { error: e.message } });
        // Let the member retry with another method.
        if (cur.status === 'pending_provider') await tx.update(schema.paymentIntents).set({ status: 'awaiting_member', provider: null, method: null, idempotencyKey: null }).where(eq(schema.paymentIntents.id, i.id));
      });
      throw bad(e.message);
    }
  }

  @Post('payments/:ref/cancel') @HttpCode(200)
  async cancel(@CurrentUser() u: AuthUser, @Param('ref') ref: string) {
    await db.transaction(async (tx) => {
      const [i] = await tx.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.reference, ref)).for('update');
      if (!i) throw notFound('Payment');
      let allowed = i.payerUserId === u.id;
      if (!allowed && i.businessId) allowed = !!(await assertBusinessAccess(u, i.businessId, 'pos.charge', {}, tx).catch(() => null));
      if (!allowed) throw forbidden();
      if (!['awaiting_business', 'awaiting_member'].includes(i.status)) throw bad(`Cannot cancel a payment that is ${i.status}`);
      await closeIntent(tx, i, 'cancelled', `Cancelled by ${i.payerUserId === u.id ? 'customer' : 'business'}`);
    });
    return { ok: true };
  }

  /* ── Provider callbacks (public, signature-verified) ── */
  @Public() @Post('payments/callbacks/:provider') @HttpCode(200)
  async callback(@Param('provider') provider: string, @Body() body: unknown, @Headers('x-gamber-signature') sig?: string) {
    const r = await handleCallback(provider, body, sig);
    if (r.result === 'invalid_signature') throw new ForbiddenException('Invalid signature');
    return r;
  }

  /** SANDBOX ONLY: simulates the customer approving/declining the push prompt on their phone. */
  @Post('payments/:ref/sandbox') @HttpCode(200)
  async simulate(@CurrentUser() u: AuthUser, @Param('ref') ref: string, @Body() body: unknown) {
    if (!demoFeatures || config.PAYMENT_MODE !== 'sandbox') throw forbidden('Sandbox simulation is disabled');
    const d = parse(z.object({ outcome: z.enum(['approve', 'decline']), tamperAmount: z.boolean().optional() }), body);
    const [i] = await db.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.reference, ref));
    if (!i || i.provider !== 'sandbox') throw notFound('Sandbox payment');
    if (i.payerUserId !== u.id && !hasPerm(u, 'payments.view')) throw forbidden();
    const payload = {
      eventId: `SBX-EVT-${randomCode(10)}`, reference: i.reference, providerRef: i.providerRef, status: d.outcome === 'approve' ? 'succeeded' : 'failed',
      amountMinor: d.tamperAmount ? i.finalMinor - 1 : i.finalMinor, currency: i.currency, reason: d.outcome === 'decline' ? 'Customer declined' : undefined,
    };
    const r = await handleCallback('sandbox', payload, signSandbox(payload));
    const [fresh] = await db.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.id, i.id));
    return { callback: r, intent: await present(fresh), _payload: payload, _signature: signSandbox(payload) };
  }

  /* ── Member history & receipts ── */
  @Get('payments')
  async mine(@CurrentUser() u: AuthUser, @Query() q: unknown) {
    const d = parse(zPage.extend({ status: z.string().optional(), kind: z.string().optional() }), q);
    const conds = [eq(schema.paymentIntents.payerUserId, u.id)] as any[];
    if (d.status) conds.push(eq(schema.paymentIntents.status, d.status as any));
    if (d.kind) conds.push(eq(schema.paymentIntents.kind, d.kind as any));
    const rows = await db.select({ i: schema.paymentIntents, business: schema.businesses.name, receipt: schema.receipts.receiptNumber }).from(schema.paymentIntents)
      .leftJoin(schema.businesses, eq(schema.businesses.id, schema.paymentIntents.businessId)).leftJoin(schema.receipts, eq(schema.receipts.intentId, schema.paymentIntents.id))
      .where(and(...conds)).orderBy(desc(schema.paymentIntents.createdAt)).limit(d.pageSize).offset((d.page - 1) * d.pageSize);
    const [{ n }] = await db.select({ n: count() }).from(schema.paymentIntents).where(and(...conds));
    const savings = await db.execute<{ c: string; s: string }>(sql`select currency as c, coalesce(sum(discount_minor),0) as s from payment_intents where payer_user_id = ${u.id} and status in ('succeeded','partially_refunded') group by currency`);
    return { ...paged(rows.map((r) => ({ ...r.i, idempotencyKey: undefined, business: r.business, receiptNumber: r.receipt })), n, d.page, d.pageSize), savings: savings.rows };
  }

  @Get('receipts')
  async receipts(@CurrentUser() u: AuthUser) {
    return db.select().from(schema.receipts).where(eq(schema.receipts.userId, u.id)).orderBy(desc(schema.receipts.createdAt)).limit(200);
  }

  @Get('receipts/:number')
  async receipt(@CurrentUser() u: AuthUser, @Param('number') number: string) {
    const [r] = await db.select().from(schema.receipts).where(eq(schema.receipts.receiptNumber, number));
    if (!r) throw notFound('Receipt');
    if (r.userId !== u.id && !hasPerm(u, 'payments.view')) {
      if (!r.businessId) throw forbidden();
      await assertBusinessAccess(u, r.businessId, 'pos.charge').catch(() => assertBusinessAccess(u, r.businessId!, 'reports.view'));
    }
    const [i] = await db.select({ status: schema.paymentIntents.status, refundedMinor: schema.paymentIntents.refundedMinor }).from(schema.paymentIntents).where(eq(schema.paymentIntents.id, r.intentId));
    return { ...r, currentStatus: i.status, refundedMinor: i.refundedMinor };
  }

  @Post('payments/:ref/refunds')
  async refund(@CurrentUser() u: AuthUser, @Param('ref') ref: string, @Body() body: unknown) {
    const d = parse(z.object({ amount: zMoneyMajor.optional(), reason: z.string().trim().min(3).max(500) }), body);
    const [i] = await db.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.reference, ref));
    if (!i) throw notFound('Payment');
    const isAdmin = hasPerm(u, 'payments.refund');
    if (!isAdmin && i.payerUserId !== u.id) {
      if (!i.businessId) throw forbidden();
      await assertBusinessAccess(u, i.businessId, 'orders.manage');
    }
    if (!['succeeded', 'partially_refunded'].includes(i.status)) throw bad('Only completed payments can be refunded');
    return requestRefund(i, d.amount ?? i.finalMinor - i.refundedMinor, d.reason, u, isAdmin);
  }

  /* ── Business POS (cashier) ── */
  @Post('businesses/:id/pos/requests')
  async createRequest(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const { business } = await assertBusinessAccess(u, id, 'pos.charge', { requireApproved: true });
    const d = parse(z.object({ amount: zMoneyMajor, description: z.string().trim().max(200).optional() }), body);
    const intent = await db.transaction(async (tx) => {
      const i = await createIntent(tx, { kind: 'qr', source: 'qr_dynamic', status: 'awaiting_member', payerUserId: null, business, currency: business.currency, originalMinor: d.amount, description: d.description || `Payment at ${business.name}`, createdBy: u.id, ttlMinutes: 10 });
      await tx.insert(schema.qrCodes).values({ businessId: id, type: 'dynamic', version: business.qrVersion, paymentIntentId: i.id });
      return i;
    });
    const payload = dynamicQrPayload(intent);
    return { intent: await present(intent), payload, svg: await QRCode.toString(payload, { type: 'svg', margin: 2, color: { dark: '#1F1A16', light: '#FFFFFF' } }) };
  }

  @Get('businesses/:id/pos/pending')
  async pending(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await assertBusinessAccess(u, id, 'pos.charge');
    const rows = await db.select({ i: schema.paymentIntents, payer: schema.users.fullName, memberNumber: schema.memberProfiles.memberNumber }).from(schema.paymentIntents)
      .leftJoin(schema.users, eq(schema.users.id, schema.paymentIntents.payerUserId)).leftJoin(schema.memberProfiles, eq(schema.memberProfiles.userId, schema.paymentIntents.payerUserId))
      .where(and(eq(schema.paymentIntents.businessId, id), eq(schema.paymentIntents.kind, 'qr'), inArray(schema.paymentIntents.status, ['awaiting_business', 'awaiting_member', 'pending_provider']), gte(schema.paymentIntents.expiresAt, new Date())))
      .orderBy(desc(schema.paymentIntents.createdAt)).limit(50);
    return rows.map((r) => ({ ...r.i, idempotencyKey: undefined, payer: r.payer, memberNumber: r.memberNumber, qrPayload: r.i.source === 'qr_dynamic' && r.i.status === 'awaiting_member' ? dynamicQrPayload(r.i) : null }));
  }

  @Post('businesses/:id/pos/:ref/confirm') @HttpCode(200)
  async confirmStatic(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('ref') ref: string, @Body() body: unknown) {
    await assertBusinessAccess(u, id, 'pos.charge', { requireApproved: true });
    const d = parse(z.object({ confirm: z.boolean() }), body);
    const i = await db.transaction(async (tx) => {
      const [i] = await tx.select().from(schema.paymentIntents).where(and(eq(schema.paymentIntents.reference, ref), eq(schema.paymentIntents.businessId, id))).for('update');
      if (!i) throw notFound('Payment');
      if (i.status !== 'awaiting_business') throw bad('This payment does not need confirmation');
      if (!d.confirm) { await closeIntent(tx, i, 'cancelled', 'Amount rejected by business'); return i; }
      const [upd] = await tx.update(schema.paymentIntents).set({ status: 'awaiting_member', businessConfirmedBy: u.id, updatedAt: new Date() }).where(eq(schema.paymentIntents.id, i.id)).returning();
      return upd;
    });
    if (i.payerUserId) await notify(i.payerUserId, { type: 'static_qr_confirmed', title: d.confirm ? 'Amount confirmed' : 'Amount rejected', body: d.confirm ? 'The business confirmed the amount. You can now pay.' : 'The business did not confirm the amount you entered.', link: `/member/pay/${i.reference}` });
    return { status: d.confirm ? 'awaiting_member' : 'cancelled' };
  }

  @Get('businesses/:id/transactions')
  async businessTx(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query() q: unknown) {
    await assertBusinessAccess(u, id, 'reports.view').catch(() => assertBusinessAccess(u, id, 'pos.charge'));
    const d = parse(zPage.extend({ status: z.string().optional(), kind: z.string().optional(), source: z.string().optional(), from: z.string().optional(), to: z.string().optional() }), q);
    const conds = [eq(schema.paymentIntents.businessId, id), inArray(schema.paymentIntents.kind, MARKET_KINDS)] as any[];
    if (d.status) conds.push(eq(schema.paymentIntents.status, d.status as any));
    if (d.kind) conds.push(eq(schema.paymentIntents.kind, d.kind as any));
    if (d.source) conds.push(eq(schema.paymentIntents.source, d.source as any));
    if (d.from) conds.push(gte(schema.paymentIntents.createdAt, new Date(d.from)));
    if (d.to) conds.push(lte(schema.paymentIntents.createdAt, new Date(d.to)));
    const rows = await db.select({ i: schema.paymentIntents, memberNumber: schema.memberProfiles.memberNumber, receipt: schema.receipts.receiptNumber }).from(schema.paymentIntents)
      .leftJoin(schema.memberProfiles, eq(schema.memberProfiles.userId, schema.paymentIntents.payerUserId)).leftJoin(schema.receipts, eq(schema.receipts.intentId, schema.paymentIntents.id))
      .where(and(...conds)).orderBy(desc(schema.paymentIntents.createdAt)).limit(d.pageSize).offset((d.page - 1) * d.pageSize);
    const [{ n }] = await db.select({ n: count() }).from(schema.paymentIntents).where(and(...conds));
    // Members' personal data is never exposed to businesses beyond the member number.
    return paged(rows.map((r) => ({ ...r.i, idempotencyKey: undefined, payerUserId: undefined, memberNumber: r.memberNumber, receiptNumber: r.receipt })), n, d.page, d.pageSize);
  }

  /* ── Administration ── */
  @Perms('payments.view') @Get('admin/payments')
  async adminList(@Query() q: unknown) {
    const d = parse(zPage.extend({ status: z.string().optional(), kind: z.string().optional(), provider: z.string().optional(), businessId: z.string().uuid().optional(), search: z.string().optional(), source: z.string().optional() }), q);
    const conds = [] as any[];
    if (d.status) conds.push(eq(schema.paymentIntents.status, d.status as any));
    if (d.kind) conds.push(eq(schema.paymentIntents.kind, d.kind as any));
    if (d.provider) conds.push(eq(schema.paymentIntents.provider, d.provider));
    if (d.source) conds.push(eq(schema.paymentIntents.source, d.source as any));
    if (d.businessId) conds.push(eq(schema.paymentIntents.businessId, d.businessId));
    if (d.search) conds.push(or(eq(schema.paymentIntents.reference, d.search.toUpperCase()), eq(schema.paymentIntents.providerRef, d.search)));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db.select({ i: schema.paymentIntents, business: schema.businesses.name, payer: schema.users.fullName }).from(schema.paymentIntents)
      .leftJoin(schema.businesses, eq(schema.businesses.id, schema.paymentIntents.businessId)).leftJoin(schema.users, eq(schema.users.id, schema.paymentIntents.payerUserId))
      .where(where).orderBy(desc(schema.paymentIntents.createdAt)).limit(d.pageSize).offset((d.page - 1) * d.pageSize);
    const [{ n }] = await db.select({ n: count() }).from(schema.paymentIntents).where(where);
    return paged(rows.map((r) => ({ ...r.i, idempotencyKey: undefined, business: r.business, payer: r.payer })), n, d.page, d.pageSize);
  }

  @Perms('payments.view') @Get('admin/payments/:ref')
  async adminDetail(@Param('ref') ref: string) {
    const [i] = await db.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.reference, ref));
    if (!i) throw notFound('Payment');
    const entries = await db.select().from(schema.journalEntries).where(eq(schema.journalEntries.refId, i.id));
    const lines = entries.length ? await db.select({ l: schema.ledgerLines, account: schema.ledgerAccounts.code }).from(schema.ledgerLines)
      .innerJoin(schema.ledgerAccounts, eq(schema.ledgerAccounts.id, schema.ledgerLines.accountId)).where(inArray(schema.ledgerLines.entryId, entries.map((e) => e.id))) : [];
    return {
      intent: await present(i),
      attempts: await db.select().from(schema.paymentAttempts).where(eq(schema.paymentAttempts.intentId, i.id)),
      callbacks: await db.select().from(schema.paymentCallbacks).where(eq(schema.paymentCallbacks.intentId, i.id)),
      refunds: await db.select().from(schema.refunds).where(eq(schema.refunds.intentId, i.id)),
      ledger: lines.map((x) => ({ ...x.l, account: x.account })),
    };
  }

  @Perms('payments.view') @Get('admin/refunds')
  async refunds(@Query('status') status?: string) {
    return db.select({ r: schema.refunds, reference: schema.paymentIntents.reference, currency: schema.paymentIntents.currency, business: schema.businesses.name })
      .from(schema.refunds).innerJoin(schema.paymentIntents, eq(schema.paymentIntents.id, schema.refunds.intentId)).leftJoin(schema.businesses, eq(schema.businesses.id, schema.paymentIntents.businessId))
      .where(status ? eq(schema.refunds.status, status as any) : undefined).orderBy(desc(schema.refunds.createdAt)).limit(200);
  }

  @Perms('payments.refund') @Post('admin/refunds/:id/decision') @HttpCode(200)
  async refundDecision(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const d = parse(z.object({ decision: z.enum(['approve', 'reject']) }), body);
    if (d.decision === 'approve') await processRefund(id, u.id);
    else {
      await db.update(schema.refunds).set({ status: 'rejected', decidedBy: u.id, decidedAt: new Date() }).where(and(eq(schema.refunds.id, id), eq(schema.refunds.status, 'requested')));
      await audit(u.id, 'refund.rejected', 'refund', id);
    }
    return { ok: true };
  }

  /** Reconciliation: compares settled intents with verified provider callbacks and flags anomalies. */
  @Perms('payments.view') @Get('admin/reconciliation')
  async reconciliation(@Query('date') date?: string) {
    const day = date ? new Date(`${date}T00:00:00Z`) : new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
    const next = new Date(day.getTime() + 86_400_000);
    const summary = await db.execute(sql`
      select provider, currency, count(*)::int as settled, sum(final_minor)::bigint as amount_minor, sum(fee_minor)::bigint as fees_minor, sum(refunded_minor)::bigint as refunded_minor
      from payment_intents where status in ('succeeded','partially_refunded','refunded') and paid_at >= ${day.toISOString()} and paid_at < ${next.toISOString()}
      group by provider, currency order by provider`);
    const unmatched = await db.execute(sql`
      select pi.reference, pi.provider, pi.final_minor, pi.currency, pi.paid_at from payment_intents pi
      where pi.status in ('succeeded','partially_refunded','refunded') and pi.provider not in ('bnpl') and pi.paid_at >= ${day.toISOString()} and pi.paid_at < ${next.toISOString()}
        and not exists (select 1 from payment_callbacks pc where pc.intent_id = pi.id and pc.signature_valid and pc.result = 'succeeded')`);
    const stuck = await db.execute(sql`select reference, provider, final_minor, currency, updated_at from payment_intents where status = 'pending_provider' and updated_at < now() - interval '30 minutes'`);
    const anomalies = await db.select().from(schema.paymentCallbacks)
      .where(and(gte(schema.paymentCallbacks.receivedAt, day), lt(schema.paymentCallbacks.receivedAt, next), inArray(schema.paymentCallbacks.result, ['invalid_signature', 'amount_mismatch', 'reference_mismatch', 'late_success', 'unknown_reference'])));
    return { date: day.toISOString().slice(0, 10), summary: summary.rows, settledWithoutVerifiedCallback: unmatched.rows, stuckPending: stuck.rows, anomalies };
  }

  @Perms('payments.view') @Get('admin/payments-suspicious')
  async suspicious() {
    const callbacks = await db.select().from(schema.paymentCallbacks).where(inArray(schema.paymentCallbacks.result, ['invalid_signature', 'amount_mismatch', 'reference_mismatch', 'late_success', 'unknown_reference'])).orderBy(desc(schema.paymentCallbacks.receivedAt)).limit(100);
    const pinLockouts = await db.execute(sql`select actor_id, count(*)::int as failures, max(created_at) as last from audit_logs where action = 'payment.pin_failed' and created_at > now() - interval '1 day' group by actor_id having count(*) >= 3`);
    const velocity = await db.execute(sql`select payer_user_id, count(*)::int as payments, sum(amount_usd_minor)::bigint as usd_minor from payment_intents where status = 'succeeded' and paid_at > now() - interval '1 hour' group by payer_user_id having count(*) >= 10`);
    return { callbacks, pinLockouts: pinLockouts.rows, highVelocity: velocity.rows };
  }

  @Perms('payments.view') @Get('admin/payment-providers')
  async providers() {
    const rows = await db.select().from(schema.paymentProviders);
    return rows.map((p) => ({ ...p, configured: ADAPTERS[p.code]?.configured() ?? false, missing: ADAPTERS[p.code]?.missingConfig() ?? [] }));
  }

  @Perms('settings.manage') @Patch('admin/payment-providers/:code')
  async updateProvider(@CurrentUser() u: AuthUser, @Param('code') code: string, @Body() body: unknown) {
    const d = parse(z.object({ enabled: z.boolean().optional(), feeBps: z.number().int().min(0).max(1000).optional() }), body);
    const adapter = ADAPTERS[code];
    if (d.enabled && (!adapter || !adapter.configured())) throw bad(`Cannot enable ${code}: ${adapter?.missingConfig().join(', ') ?? 'unknown provider'}`);
    if (d.enabled && code !== 'sandbox' && !config.ALLOW_LIVE_FINANCIAL_SERVICES) throw bad('Live providers are blocked for this deployment (ALLOW_LIVE_FINANCIAL_SERVICES=false)');
    const [p] = await db.update(schema.paymentProviders).set(d).where(eq(schema.paymentProviders.code, code)).returning();
    await audit(u.id, 'payment_provider.updated', 'payment_provider', code, d);
    return p;
  }
}

async function activeMembershipOrThrow(userId: string, allowAnyPayer = false) {
  const m = await activeMembership(userId);
  if (!m && !allowAnyPayer) throw forbidden('An approved, active GAMBER membership is required');
  return m;
}
