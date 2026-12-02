import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { bpsOf, toUsdMinor, parseMajorToMinor, allocateProportionally } from '../../src/common/money';
import {
  resolveDiscount, applyDiscount, resolveCommission, computeSplit, vipProgress, calendarPeriod,
  bnplSummary, canDrawCredit, allocateRepayment, assessCredit, purchasePosting, refundPosting,
  nightsBetween, scheduleSlots, queueCode, vipExpiry, type DiscountRuleLike,
} from '../../src/domain/rules';

const base: Omit<DiscountRuleLike, 'id' | 'membershipLevel' | 'percentBps'> = {
  kind: 'membership', countryId: null, cityId: null, categoryId: null, businessId: null, productId: null, serviceId: null,
  minSpendUsdMinor: 0, startsAt: null, endsAt: null, status: 'active', stackable: false,
};
const ctx = { countryId: 'SO', cityId: 'GAR', categoryId: 'grocery', businessId: 'b1', productId: 'p1', purchaseUsdMinor: 10_000, now: new Date('2026-12-02T10:00:00Z'), allowStacking: false };
const groceryStd: DiscountRuleLike = { ...base, id: 'std', membershipLevel: 'standard', percentBps: 500, categoryId: 'grocery' };
const groceryVip: DiscountRuleLike = { ...base, id: 'vip', membershipLevel: 'vip', percentBps: 1000, categoryId: 'grocery' };

describe('money', () => {
  test('basis points round half-up to minor units', () => {
    assert.equal(bpsOf(10_000, 500), 500); // $100 * 5% = $5
    assert.equal(bpsOf(10_000, 1000), 1000);
    assert.equal(bpsOf(999, 500), 50); // 49.95 → 50
    assert.equal(bpsOf(0, 500), 0);
    assert.throws(() => bpsOf(-1, 500));
    assert.throws(() => bpsOf(100, 10_001));
  });
  test('currency conversion to USD uses the supplied rate', () => {
    assert.equal(toUsdMinor(12_345, 'USD', '1'), 12_345);
    assert.equal(toUsdMinor(1_300_000, 'KES', '0.0077'), 10_010); // KES 13,000 ≈ $100.10
    assert.equal(toUsdMinor(5_700_000, 'SOS', '0.00175'), 9_975);
    assert.throws(() => toUsdMinor(100, 'KES', '0'));
  });
  test('parsing major amounts', () => {
    assert.equal(parseMajorToMinor('100'), 10_000);
    assert.equal(parseMajorToMinor('12.5'), 1_250);
    assert.equal(parseMajorToMinor('0.07'), 7);
    assert.throws(() => parseMajorToMinor('1.234'));
    assert.throws(() => parseMajorToMinor('-5'));
  });
  test('proportional allocation sums exactly', () => {
    const parts = allocateProportionally(100, [1, 1, 1]);
    assert.equal(parts.reduce((a, b) => a + b, 0), 100);
  });
});

describe('discount engine', () => {
  test('Standard member gets 5% on $100 → pays $95', () => {
    const d = resolveDiscount([groceryStd, groceryVip], { ...ctx, level: 'standard' });
    assert.deepEqual(d, { bps: 500, ruleIds: ['std'] });
    assert.deepEqual(applyDiscount(10_000, d.bps), { originalMinor: 10_000, discountMinor: 500, finalMinor: 9_500, bps: 500 });
  });
  test('VIP member gets 10% on $100 → pays $90', () => {
    const d = resolveDiscount([groceryStd, groceryVip], { ...ctx, level: 'vip' });
    assert.equal(d.bps, 1000);
    assert.equal(applyDiscount(10_000, d.bps).finalMinor, 9_000);
  });
  test('non-members receive no membership discount', () => {
    assert.equal(resolveDiscount([groceryStd, groceryVip], { ...ctx, level: null }).bps, 0);
  });
  test('VIP never receives less than Standard', () => {
    const bizStd: DiscountRuleLike = { ...base, id: 'biz', membershipLevel: 'standard', percentBps: 1200, businessId: 'b1' };
    assert.equal(resolveDiscount([groceryVip, bizStd], { ...ctx, level: 'vip' }).bps, 1200);
  });
  test('VIP falls back to Standard rule when no VIP rule matches', () => {
    assert.equal(resolveDiscount([groceryStd], { ...ctx, level: 'vip' }).bps, 500);
  });
  test('more specific rule wins over general rule', () => {
    const global: DiscountRuleLike = { ...base, id: 'g', membershipLevel: 'standard', percentBps: 800 };
    const product: DiscountRuleLike = { ...base, id: 'p', membershipLevel: 'standard', percentBps: 300, productId: 'p1' };
    assert.deepEqual(resolveDiscount([global, product], { ...ctx, level: 'standard' }).ruleIds, ['p']);
  });
  test('suspended, expired, future and excluded rules are ignored', () => {
    const rules: DiscountRuleLike[] = [
      { ...groceryStd, id: 's', status: 'suspended' },
      { ...groceryStd, id: 'e', endsAt: new Date('2026-01-01') },
      { ...groceryStd, id: 'f', startsAt: new Date('2027-01-01') },
      { ...groceryStd, id: 'x', excludedProductIds: ['p1'] },
    ];
    assert.equal(resolveDiscount(rules, { ...ctx, level: 'standard' }).bps, 0);
  });
  test('minimum spend is enforced', () => {
    const r = { ...groceryStd, minSpendUsdMinor: 20_000 };
    assert.equal(resolveDiscount([r], { ...ctx, level: 'standard' }).bps, 0);
    assert.equal(resolveDiscount([r], { ...ctx, level: 'standard', purchaseUsdMinor: 20_000 }).bps, 500);
  });
  test('discounts do not stack unless explicitly allowed', () => {
    const promo: DiscountRuleLike = { ...base, id: 'promo', kind: 'promotion', membershipLevel: 'any', percentBps: 700, stackable: true };
    const std = { ...groceryStd, stackable: true };
    assert.deepEqual(resolveDiscount([std, promo], { ...ctx, level: 'standard' }), { bps: 700, ruleIds: ['promo'] });
    assert.deepEqual(resolveDiscount([std, promo], { ...ctx, level: 'standard', allowStacking: true }), { bps: 1200, ruleIds: ['std', 'promo'] });
    assert.equal(resolveDiscount([groceryStd, promo], { ...ctx, level: 'standard', allowStacking: true }).bps, 700, 'non-stackable rule never stacks');
  });
  test('VIP-only promotions are not given to standard members', () => {
    const vipPromo: DiscountRuleLike = { ...base, id: 'vp', kind: 'promotion', membershipLevel: 'vip', percentBps: 2000 };
    assert.equal(resolveDiscount([groceryStd, vipPromo], { ...ctx, level: 'standard' }).bps, 500);
    assert.equal(resolveDiscount([groceryStd, vipPromo], { ...ctx, level: 'vip' }).bps, 2000);
  });
});

describe('commission', () => {
  const rules = [
    { id: 'global', countryId: null, cityId: null, categoryId: null, businessId: null, transactionKind: null, rateBps: 300, active: true },
    { id: 'biz', countryId: null, cityId: null, categoryId: null, businessId: 'b1', transactionKind: null, rateBps: 200, active: true },
    { id: 'off', countryId: null, cityId: null, categoryId: null, businessId: 'b2', transactionKind: null, rateBps: 100, active: false },
  ];
  test('3% commission on $100 → platform $3, business $97', () => {
    const c = resolveCommission(rules, { countryId: 'SO', cityId: 'GAR', categoryId: 'x', businessId: 'b9', kind: 'qr' }, 250);
    assert.equal(c.bps, 300);
    assert.deepEqual(computeSplit(10_000, c.bps, 0), { commissionMinor: 300, feeMinor: 0, businessNetMinor: 9_700 });
  });
  test('business-specific rule overrides global; inactive rules ignored; default used when none', () => {
    assert.equal(resolveCommission(rules, { countryId: 'SO', cityId: 'GAR', categoryId: 'x', businessId: 'b1', kind: 'qr' }, 250).bps, 200);
    assert.equal(resolveCommission(rules.slice(2), { countryId: 'SO', cityId: 'GAR', categoryId: 'x', businessId: 'b2', kind: 'qr' }, 250).bps, 250);
  });
  test('fees are deducted from the business, not platform revenue', () => {
    assert.deepEqual(computeSplit(9_500, 300, 100), { commissionMinor: 285, feeMinor: 95, businessNetMinor: 9_120 });
  });
});

describe('VIP qualification', () => {
  test('progress example from the specification: $220 of $300 → $80 remaining, 73.33%', () => {
    assert.deepEqual(vipProgress(22_000, 30_000), { qualifyingUsdMinor: 22_000, thresholdUsdMinor: 30_000, remainingUsdMinor: 8_000, percent: 73.33, eligible: false });
  });
  test('eligibility at threshold', () => {
    assert.equal(vipProgress(30_000, 30_000).eligible, true);
    assert.equal(vipProgress(45_000, 30_000).percent, 100);
  });
  test('calendar month periods', () => {
    const p = calendarPeriod(new Date('2026-12-31T23:00:00Z'));
    assert.equal(p.period, '2026-12');
    assert.equal(p.end.toISOString(), '2027-01-01T00:00:00.000Z');
  });
  test('VIP expiry policies', () => {
    assert.equal(vipExpiry('permanent', new Date()), null);
    assert.equal(vipExpiry('annual', new Date('2026-12-02T00:00:00Z'))!.toISOString(), '2027-12-02T00:00:00.000Z');
  });
});

describe('BNPL credit', () => {
  const p = (id: string, amt: number, repaid = 0, day = 1) => ({ id, amountUsdMinor: amt, repaidUsdMinor: repaid, createdAt: new Date(2026, 11, day), status: 'open' });
  test('specification example: $50 limit, $20 then $15 → $15 available, $35 outstanding', () => {
    const s = bnplSummary(5_000, [p('a', 2_000), p('b', 1_500, 0, 2)]);
    assert.deepEqual(s, { limitUsdMinor: 5_000, outstandingUsdMinor: 3_500, availableUsdMinor: 1_500 });
  });
  test('purchases beyond available credit are refused', () => {
    assert.equal(canDrawCredit(5_000, 3_500, 1_500), true);
    assert.equal(canDrawCredit(5_000, 3_500, 1_501), false);
    assert.equal(canDrawCredit(5_000, 0, 0), false);
  });
  test('repaying $35 restores the full $50 limit', () => {
    const purchases = [p('a', 2_000), p('b', 1_500, 0, 2)];
    const alloc = allocateRepayment(purchases, 3_500);
    assert.deepEqual(alloc, [{ id: 'a', applied: 2_000, fullyRepaid: true }, { id: 'b', applied: 1_500, fullyRepaid: true }]);
    const after = purchases.map((x) => ({ ...x, repaidUsdMinor: x.amountUsdMinor, status: 'repaid' }));
    assert.equal(bnplSummary(5_000, after).availableUsdMinor, 5_000);
  });
  test('partial repayment goes to the oldest purchase first; over-payment rejected', () => {
    assert.deepEqual(allocateRepayment([p('b', 1_500, 0, 2), p('a', 2_000)], 2_500), [
      { id: 'a', applied: 2_000, fullyRepaid: true }, { id: 'b', applied: 500, fullyRepaid: false },
    ]);
    assert.throws(() => allocateRepayment([p('a', 2_000)], 2_001));
  });
  test('credit assessment never approves non-VIP members', () => {
    const r = assessCredit({ monthlySalaryUsdMinor: 100_000, monthsAsMember: 12, vipActive: false, hasGuarantor: true, guarantorVerified: true, qualifyingSpend3mUsdMinor: 200_000, refundsOrChargebacks: 0, requestedUsdMinor: 5_000 });
    assert.equal(r.recommendation, 'reject');
    const ok = assessCredit({ monthlySalaryUsdMinor: 60_000, monthsAsMember: 4, vipActive: true, hasGuarantor: true, guarantorVerified: true, qualifyingSpend3mUsdMinor: 95_000, refundsOrChargebacks: 0, requestedUsdMinor: 5_000 });
    assert.equal(ok.recommendation, 'approve');
  });
});

describe('ledger postings', () => {
  const accts = { fundingAccount: 'clearing', payableAccount: 'payable', revenueAccount: 'revenue', feeAccount: 'fees' };
  test('purchase posting balances and credits commission to revenue only', () => {
    const lines = purchasePosting({ finalMinor: 9_500, commissionMinor: 285, feeMinor: 95, ...accts });
    assert.equal(lines.find((l) => l.account === 'revenue')!.credit, 285);
    assert.equal(lines.find((l) => l.account === 'payable')!.credit, 9_120);
  });
  test('full refund reverses every line', () => {
    const lines = refundPosting({ refundMinor: 9_500, finalMinor: 9_500, commissionMinor: 285, feeMinor: 95, ...accts });
    assert.equal(lines.find((l) => l.account === 'revenue')!.debit, 285);
    assert.equal(lines.find((l) => l.account === 'clearing')!.credit, 9_500);
    assert.throws(() => refundPosting({ refundMinor: 9_501, finalMinor: 9_500, commissionMinor: 0, feeMinor: 0, ...accts }));
  });
});

describe('hotel & hospital helpers', () => {
  test('nights between dates', () => {
    assert.equal(nightsBetween('2026-12-10', '2026-12-13'), 3);
    assert.throws(() => nightsBetween('2026-12-10', '2026-12-10'));
  });
  test('schedule slots and queue codes', () => {
    assert.deepEqual(scheduleSlots('09:00', '10:00', 15), ['09:00', '09:15', '09:30', '09:45']);
    assert.equal(queueCode('A', 25), 'A025');
  });
});
