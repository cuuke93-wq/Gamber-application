/**
 * Shared platform services: audit trail, settings, exchange rates, ledger, numbering.
 */
import { and, desc, eq, lte, sql } from 'drizzle-orm';
import { db, schema, type DbOrTx } from '../db/db';
import { toUsdMinor } from '../common/money';
import { randomCode } from '../common/crypto';
import type { PostingLine } from '../domain/rules';

/* ───────────── Audit ───────────── */
export async function audit(
  actorId: string | null | undefined, action: string, entityType: string, entityId: string | null | undefined,
  data?: Record<string, unknown>, ip?: string, conn: DbOrTx = db,
) {
  await conn.insert(schema.auditLogs).values({ actorId: actorId ?? null, action, entityType, entityId: entityId ?? null, data: data ?? null, ip: ip ?? null });
}

/* ───────────── Settings ───────────── */
export const SETTING_DEFAULTS = {
  vip_threshold_usd_minor: 30_000,
  vip_approval_policy: 'auto' as 'auto' | 'manual',
  vip_validity_policy: 'annual' as 'permanent' | 'annual' | 'monthly',
  allow_discount_stacking: false,
  max_stacked_discount_bps: 2_500,
  default_commission_bps: 300,
  standard_membership_fee_usd_minor: 0,
  payment_intent_ttl_minutes: 15,
  bnpl_default_limit_usd_minor: 5_000,
  bnpl_max_limit_usd_minor: 5_000,
  bnpl_repayment_days: 30,
  bnpl_suspend_after_overdue_days: 14,
  bnpl_agreement_version: 'BNPL-2026-12-v1',
  support_email: 'support@gamber.example',
  data_retention_rejected_applications_days: 365,
};
export type Settings = typeof SETTING_DEFAULTS;

export async function getSettings(conn: DbOrTx = db): Promise<Settings> {
  const rows = await conn.select().from(schema.systemSettings);
  const out: any = { ...SETTING_DEFAULTS };
  for (const r of rows) if (r.key in out) out[r.key] = r.value;
  return out;
}
export async function getSetting<K extends keyof Settings>(key: K, conn: DbOrTx = db): Promise<Settings[K]> {
  const [r] = await conn.select().from(schema.systemSettings).where(eq(schema.systemSettings.key, key));
  return (r ? r.value : SETTING_DEFAULTS[key]) as Settings[K];
}

/* ───────────── Exchange rates ───────────── */
export async function currentRate(currency: string, at = new Date(), conn: DbOrTx = db): Promise<{ id: string | null; usdPerUnit: string }> {
  if (currency === 'USD') return { id: null, usdPerUnit: '1' };
  const [r] = await conn.select().from(schema.exchangeRates)
    .where(and(eq(schema.exchangeRates.currency, currency), lte(schema.exchangeRates.effectiveAt, at)))
    .orderBy(desc(schema.exchangeRates.effectiveAt)).limit(1);
  if (!r) throw new Error(`No exchange rate configured for ${currency}`);
  return { id: r.id, usdPerUnit: r.usdPerUnit };
}
export async function convertToUsd(amountMinor: number, currency: string, conn: DbOrTx = db) {
  const rate = await currentRate(currency, new Date(), conn);
  return { usdMinor: toUsdMinor(amountMinor, currency, rate.usdPerUnit), rate: rate.usdPerUnit };
}

/* ───────────── Ledger ───────────── */
type AccountSpec = { code: string; name: string; type: 'asset' | 'liability' | 'revenue' | 'expense' | 'equity'; currency: string; businessId?: string | null };

export const Accounts = {
  providerClearing: (provider: string, currency: string): AccountSpec => ({ code: `ASSET:CLEARING:${provider}:${currency}`, name: `Provider clearing – ${provider} (${currency})`, type: 'asset', currency }),
  bnplReceivable: (currency: string): AccountSpec => ({ code: `ASSET:BNPL_RECEIVABLE:${currency}`, name: `BNPL receivable (${currency})`, type: 'asset', currency }),
  businessPayable: (businessId: string, currency: string): AccountSpec => ({ code: `LIAB:BUSINESS_PAYABLE:${businessId}:${currency}`, name: `Business payable (${currency})`, type: 'liability', currency, businessId }),
  feesPayable: (provider: string, currency: string): AccountSpec => ({ code: `LIAB:PROVIDER_FEES:${provider}:${currency}`, name: `Provider fees – ${provider} (${currency})`, type: 'liability', currency }),
  commissionRevenue: (currency: string): AccountSpec => ({ code: `REV:COMMISSION:${currency}`, name: `Commission revenue (${currency})`, type: 'revenue', currency }),
  subscriptionRevenue: (currency: string): AccountSpec => ({ code: `REV:SUBSCRIPTIONS:${currency}`, name: `Subscription revenue (${currency})`, type: 'revenue', currency }),
  advertisingRevenue: (currency: string): AccountSpec => ({ code: `REV:ADVERTISING:${currency}`, name: `Advertising & promotion revenue (${currency})`, type: 'revenue', currency }),
  payoutBank: (currency: string): AccountSpec => ({ code: `ASSET:PAYOUT_BANK:${currency}`, name: `Settlement bank (${currency})`, type: 'asset', currency }),
};

async function ensureAccount(conn: DbOrTx, spec: AccountSpec): Promise<string> {
  await conn.insert(schema.ledgerAccounts).values({ code: spec.code, name: spec.name, type: spec.type, currency: spec.currency, businessId: spec.businessId ?? null }).onConflictDoNothing();
  const [a] = await conn.select({ id: schema.ledgerAccounts.id }).from(schema.ledgerAccounts).where(eq(schema.ledgerAccounts.code, spec.code));
  return a.id;
}

/**
 * Posts a balanced journal entry. Lines reference AccountSpecs by their code; a DB constraint trigger
 * re-verifies the balance at commit. Must be called inside the caller's transaction.
 */
export async function postJournal(
  conn: DbOrTx, memo: string, refType: string, refId: string | null, currency: string, usdPerUnit: string,
  lines: (PostingLine & { spec: AccountSpec })[], createdBy?: string | null,
) {
  const [entry] = await conn.insert(schema.journalEntries).values({ memo, refType, refId, createdBy: createdBy ?? null }).returning();
  for (const l of lines) {
    if (l.debit === 0 && l.credit === 0) continue;
    const accountId = await ensureAccount(conn, l.spec);
    await conn.insert(schema.ledgerLines).values({
      entryId: entry.id, accountId, debitMinor: l.debit, creditMinor: l.credit, currency,
      usdMinor: toUsdMinor(l.debit || l.credit, currency, usdPerUnit),
    });
  }
  return entry.id;
}

/* ───────────── Human-friendly reference numbers ───────────── */
export function reference(prefix: string, len = 8) {
  return `${prefix}-${randomCode(len)}`;
}
export async function nextSequence(name: string, conn: DbOrTx = db): Promise<number> {
  await conn.execute(sql.raw(`create sequence if not exists seq_${name.replace(/[^a-z_]/g, '')}`));
  const r = await conn.execute<{ n: string }>(sql.raw(`select nextval('seq_${name.replace(/[^a-z_]/g, '')}') as n`));
  return Number(r.rows[0].n);
}
