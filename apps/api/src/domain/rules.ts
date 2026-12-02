/**
 * Pure, side-effect-free business rules. Every financial calculation in GAMBER flows through here
 * and is covered by unit tests in test/unit. Services load data, call these, and persist results.
 */
import { bpsOf } from '../common/money';

export type MembershipLevel = 'standard' | 'vip';

/* ───────────────────────── Discount engine ───────────────────────── */

export interface DiscountRuleLike {
  id: string;
  kind: 'membership' | 'promotion';
  membershipLevel: 'standard' | 'vip' | 'any';
  percentBps: number;
  countryId: string | null;
  cityId: string | null;
  categoryId: string | null;
  businessId: string | null;
  productId: string | null;
  serviceId: string | null;
  minSpendUsdMinor: number;
  startsAt: Date | null;
  endsAt: Date | null;
  status: 'active' | 'suspended';
  stackable: boolean;
  excludedProductIds?: string[];
}

export interface DiscountContext {
  level: MembershipLevel | null; // null = not an active member → no membership discounts
  countryId: string;
  cityId: string;
  categoryId: string;
  businessId: string;
  productId?: string | null;
  serviceId?: string | null;
  purchaseUsdMinor: number; // used for minimum-spend checks
  now: Date;
  allowStacking: boolean;
  maxStackedBps?: number;
}

export interface DiscountDecision {
  bps: number;
  ruleIds: string[];
}

const SCOPE_WEIGHTS = { productId: 32, serviceId: 32, businessId: 16, categoryId: 4, cityId: 2, countryId: 1 } as const;

export function ruleSpecificity(r: Pick<DiscountRuleLike, keyof typeof SCOPE_WEIGHTS>): number {
  let s = 0;
  for (const [k, w] of Object.entries(SCOPE_WEIGHTS)) if ((r as any)[k]) s += w;
  return s;
}

function scopeMatches(r: DiscountRuleLike, c: DiscountContext): boolean {
  if (r.countryId && r.countryId !== c.countryId) return false;
  if (r.cityId && r.cityId !== c.cityId) return false;
  if (r.categoryId && r.categoryId !== c.categoryId) return false;
  if (r.businessId && r.businessId !== c.businessId) return false;
  if (r.productId && r.productId !== c.productId) return false;
  if (r.serviceId && r.serviceId !== c.serviceId) return false;
  if (c.productId && r.excludedProductIds?.includes(c.productId)) return false;
  return true;
}

function isLive(r: DiscountRuleLike, c: DiscountContext): boolean {
  if (r.status !== 'active') return false;
  if (r.startsAt && r.startsAt > c.now) return false;
  if (r.endsAt && r.endsAt <= c.now) return false;
  if (r.minSpendUsdMinor > 0 && c.purchaseUsdMinor < r.minSpendUsdMinor) return false;
  return true;
}

function best(rules: DiscountRuleLike[]): DiscountRuleLike | undefined {
  return [...rules].sort((a, b) => ruleSpecificity(b) - ruleSpecificity(a) || b.percentBps - a.percentBps)[0];
}

/**
 * Picks the applicable discount for one line/purchase.
 * - Membership rules: the most specific matching rule for the member's level wins. VIP members fall back
 *   to standard rules where no VIP/any rule matches (VIP never gets less than Standard).
 * - Promotions: the best matching promotion is considered.
 * - Without stacking, the single highest percentage wins. Stacking only applies when the platform setting
 *   allows it AND both rules are marked stackable; the total is capped.
 */
export function resolveDiscount(rules: DiscountRuleLike[], c: DiscountContext): DiscountDecision {
  if (!c.level) return { bps: 0, ruleIds: [] };
  const live = rules.filter((r) => isLive(r, c) && scopeMatches(r, c));
  const forLevel = (lvl: string) => live.filter((r) => r.kind === 'membership' && (r.membershipLevel === lvl || r.membershipLevel === 'any'));

  let membership = best(forLevel(c.level));
  if (c.level === 'vip') {
    const std = best(forLevel('standard'));
    if (std && (!membership || std.percentBps > membership.percentBps)) membership = std;
  }
  const promo = best(live.filter((r) => r.kind === 'promotion' && (r.membershipLevel === 'any' || r.membershipLevel === c.level)));

  if (membership && promo && c.allowStacking && membership.stackable && promo.stackable) {
    const cap = c.maxStackedBps ?? 5_000;
    return { bps: Math.min(cap, membership.percentBps + promo.percentBps), ruleIds: [membership.id, promo.id] };
  }
  const winner = [membership, promo].filter(Boolean).sort((a, b) => b!.percentBps - a!.percentBps)[0];
  return winner ? { bps: winner.percentBps, ruleIds: [winner.id] } : { bps: 0, ruleIds: [] };
}

export interface PricedAmount { originalMinor: number; discountMinor: number; finalMinor: number; bps: number }
export function applyDiscount(originalMinor: number, bps: number): PricedAmount {
  const discountMinor = bpsOf(originalMinor, bps);
  return { originalMinor, discountMinor, finalMinor: originalMinor - discountMinor, bps };
}

/* ───────────────────────── Commission ───────────────────────── */

export interface CommissionRuleLike {
  id: string;
  countryId: string | null;
  cityId: string | null;
  categoryId: string | null;
  businessId: string | null;
  transactionKind: string | null;
  rateBps: number;
  active: boolean;
}
export interface CommissionContext { countryId: string; cityId: string; categoryId: string; businessId: string; kind: string }

export function resolveCommission(rules: CommissionRuleLike[], c: CommissionContext, defaultBps: number): { bps: number; ruleId: string | null } {
  const score = (r: CommissionRuleLike) =>
    (r.businessId ? 16 : 0) + (r.transactionKind ? 8 : 0) + (r.categoryId ? 4 : 0) + (r.cityId ? 2 : 0) + (r.countryId ? 1 : 0);
  const match = rules.filter((r) => r.active
    && (!r.countryId || r.countryId === c.countryId) && (!r.cityId || r.cityId === c.cityId)
    && (!r.categoryId || r.categoryId === c.categoryId) && (!r.businessId || r.businessId === c.businessId)
    && (!r.transactionKind || r.transactionKind === c.kind));
  const winner = match.sort((a, b) => score(b) - score(a))[0];
  return winner ? { bps: winner.rateBps, ruleId: winner.id } : { bps: defaultBps, ruleId: null };
}

/**
 * Commission is charged on the amount the customer actually paid (after membership discount).
 * Payment-provider fees are deducted from the business settlement, not from platform revenue.
 */
export function computeSplit(finalMinor: number, commissionBps: number, feeBps: number) {
  const commissionMinor = bpsOf(finalMinor, commissionBps);
  const feeMinor = bpsOf(finalMinor, feeBps);
  return { commissionMinor, feeMinor, businessNetMinor: finalMinor - commissionMinor - feeMinor };
}

/* ───────────────────────── VIP qualification ───────────────────────── */

export function vipProgress(qualifyingUsdMinor: number, thresholdUsdMinor: number) {
  const remaining = Math.max(0, thresholdUsdMinor - qualifyingUsdMinor);
  const percent = thresholdUsdMinor === 0 ? 100 : Math.min(100, Math.floor((qualifyingUsdMinor * 10_000) / thresholdUsdMinor) / 100);
  return { qualifyingUsdMinor, thresholdUsdMinor, remainingUsdMinor: remaining, percent, eligible: qualifyingUsdMinor >= thresholdUsdMinor };
}

export function calendarPeriod(d: Date): { period: string; start: Date; end: Date } {
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  return { period: `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`, start, end };
}

export function vipExpiry(policy: 'permanent' | 'annual' | 'monthly', from: Date): Date | null {
  if (policy === 'permanent') return null;
  const d = new Date(from);
  if (policy === 'annual') d.setUTCFullYear(d.getUTCFullYear() + 1);
  else { d.setUTCMonth(d.getUTCMonth() + 2, 1); d.setUTCHours(0, 0, 0, 0); } // through end of following month
  return d;
}

/* ───────────────────────── BNPL ───────────────────────── */

export interface BnplPurchaseLike { id: string; amountUsdMinor: number; repaidUsdMinor: number; createdAt: Date; status: string }

export function bnplSummary(limitUsdMinor: number, purchases: BnplPurchaseLike[]) {
  const outstanding = purchases
    .filter((p) => p.status === 'open' || p.status === 'overdue')
    .reduce((s, p) => s + (p.amountUsdMinor - p.repaidUsdMinor), 0);
  return { limitUsdMinor, outstandingUsdMinor: outstanding, availableUsdMinor: Math.max(0, limitUsdMinor - outstanding) };
}

export function canDrawCredit(limitUsdMinor: number, outstandingUsdMinor: number, amountUsdMinor: number): boolean {
  return amountUsdMinor > 0 && outstandingUsdMinor + amountUsdMinor <= limitUsdMinor;
}

/** Allocates a repayment to the oldest open purchases first. Rejects over-payment. */
export function allocateRepayment(purchases: BnplPurchaseLike[], amountUsdMinor: number) {
  const open = purchases.filter((p) => p.status === 'open' || p.status === 'overdue').sort((a, b) => +a.createdAt - +b.createdAt);
  const outstanding = open.reduce((s, p) => s + p.amountUsdMinor - p.repaidUsdMinor, 0);
  if (amountUsdMinor <= 0) throw new Error('Repayment must be positive');
  if (amountUsdMinor > outstanding) throw new Error('Repayment exceeds outstanding balance');
  let left = amountUsdMinor;
  const allocations: { id: string; applied: number; fullyRepaid: boolean }[] = [];
  for (const p of open) {
    if (left === 0) break;
    const due = p.amountUsdMinor - p.repaidUsdMinor;
    const applied = Math.min(due, left);
    left -= applied;
    allocations.push({ id: p.id, applied, fullyRepaid: applied === due });
  }
  return allocations;
}

/** Transparent, explainable credit scoring for the initial $50 facility (no bureau data available). */
export function assessCredit(input: {
  monthlySalaryUsdMinor: number; monthsAsMember: number; vipActive: boolean; hasGuarantor: boolean;
  guarantorVerified: boolean; qualifyingSpend3mUsdMinor: number; refundsOrChargebacks: number; requestedUsdMinor: number;
}) {
  const factors: { factor: string; points: number }[] = [];
  const add = (factor: string, points: number) => factors.push({ factor, points });
  add('VIP membership active', input.vipActive ? 20 : -100);
  add('Monthly income', input.monthlySalaryUsdMinor >= 50_000 ? 25 : input.monthlySalaryUsdMinor >= 20_000 ? 15 : input.monthlySalaryUsdMinor > 0 ? 5 : 0);
  add('Membership tenure', Math.min(15, input.monthsAsMember * 3));
  add('Guarantor on file', input.hasGuarantor ? (input.guarantorVerified ? 15 : 8) : 0);
  add('Purchase history (3 months)', input.qualifyingSpend3mUsdMinor >= 90_000 ? 20 : input.qualifyingSpend3mUsdMinor >= 30_000 ? 12 : 4);
  add('Refunds / reversals', -10 * input.refundsOrChargebacks);
  add('Requested amount vs income', input.monthlySalaryUsdMinor > 0 && input.requestedUsdMinor > input.monthlySalaryUsdMinor * 0.25 ? -15 : 0);
  const score = Math.max(0, Math.min(100, factors.reduce((s, f) => s + f.points, 0)));
  const recommendation = !input.vipActive ? 'reject' : score >= 60 ? 'approve' : score >= 40 ? 'manual_review' : 'reject';
  return { score, factors, recommendation };
}

/* ───────────────────────── Ledger postings ───────────────────────── */

export interface PostingLine { account: string; debit: number; credit: number }

export function assertBalanced(lines: PostingLine[]) {
  const d = lines.reduce((s, l) => s + l.debit, 0);
  const c = lines.reduce((s, l) => s + l.credit, 0);
  if (d !== c) throw new Error(`Unbalanced posting: debit ${d} != credit ${c}`);
  if (lines.some((l) => l.debit < 0 || l.credit < 0 || (l.debit > 0 && l.credit > 0))) throw new Error('Invalid posting line');
  return lines.filter((l) => l.debit > 0 || l.credit > 0);
}

/** Customer purchase settled by a provider (or by BNPL credit, in which case `fundingAccount` is the BNPL receivable). */
export function purchasePosting(a: { finalMinor: number; commissionMinor: number; feeMinor: number; fundingAccount: string; payableAccount: string; revenueAccount: string; feeAccount: string }) {
  return assertBalanced([
    { account: a.fundingAccount, debit: a.finalMinor, credit: 0 },
    { account: a.revenueAccount, debit: 0, credit: a.commissionMinor },
    { account: a.feeAccount, debit: 0, credit: a.feeMinor },
    { account: a.payableAccount, debit: 0, credit: a.finalMinor - a.commissionMinor - a.feeMinor },
  ]);
}

/** Refund: reverses the purchase proportionally (commission and fees are returned pro-rata). */
export function refundPosting(a: { refundMinor: number; finalMinor: number; commissionMinor: number; feeMinor: number; fundingAccount: string; payableAccount: string; revenueAccount: string; feeAccount: string }) {
  if (a.refundMinor > a.finalMinor) throw new Error('Refund exceeds amount paid');
  const commission = Math.floor((a.commissionMinor * a.refundMinor) / Math.max(1, a.finalMinor));
  const fee = Math.floor((a.feeMinor * a.refundMinor) / Math.max(1, a.finalMinor));
  return assertBalanced([
    { account: a.payableAccount, debit: a.refundMinor - commission - fee, credit: 0 },
    { account: a.revenueAccount, debit: commission, credit: 0 },
    { account: a.feeAccount, debit: fee, credit: 0 },
    { account: a.fundingAccount, debit: 0, credit: a.refundMinor },
  ]);
}

/* ───────────────────────── Hotels & hospital helpers ───────────────────────── */

export function nightsBetween(checkIn: string, checkOut: string): number {
  const ms = Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`);
  const n = ms / 86_400_000;
  if (!Number.isInteger(n) || n <= 0) throw new Error('Check-out must be after check-in');
  return n;
}

export function scheduleSlots(start: string, end: string, slotMinutes: number): string[] {
  const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const out: string[] = [];
  for (let t = toMin(start); t + slotMinutes <= toMin(end); t += slotMinutes) {
    out.push(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`);
  }
  return out;
}

export function queueCode(prefix: string, n: number): string {
  return `${prefix}${String(n).padStart(3, '0')}`;
}
