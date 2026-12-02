/**
 * Phase 5: Buy Now Pay Later (VIP credit).
 *
 * Regulatory gating: BNPL is controlled per country (`countries.bnpl_mode`): disabled → sandbox → live. "live"
 * requires a recorded licence reference AND ALLOW_LIVE_FINANCIAL_SERVICES=true. VIP membership alone never grants
 * credit: members apply separately, are assessed, and an administrator records the decision.
 * No interest, fees or penalties are charged by this module.
 */
import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Tx } from '../db/db';
import { CurrentUser, Perms, type AuthUser } from '../common/auth';
import { bad, conflict, forbidden, ipOf, notFound, parse } from '../common/http';
import { fromUsdMinor } from '../common/money';
import { audit, currentRate, getSettings } from '../core/core';
import { notify, notifyAdmins } from '../core/notify';
import { allocateRepayment, assessCredit, bnplSummary, canDrawCredit, calendarPeriod } from '../domain/rules';
import { activeMembership } from './access';
import { memberSalaryUsdMinor } from './members';
import { qualifyingSpendUsd } from './pricing';
import { createIntent, registerIntentHooks, setBnplHandler } from './payments';

export const AGREEMENT_TEXT = (days: number, version: string) => `GAMBER VIP Credit Agreement (${version})
1. GAMBER may extend a revolving credit limit (initially up to USD 50 equivalent) for purchases at participating businesses.
2. Each purchase made with VIP Credit must be repaid in full within ${days} days of the purchase date.
3. No interest, service fees or late penalties are charged under this agreement.
4. Repaying restores your available credit. Repayments are applied to your oldest purchase first.
5. If a repayment is overdue, GAMBER may suspend your VIP Credit and, after continued non-payment, close the account and pursue recovery of the outstanding principal only, including contacting your registered guarantor.
6. Your credit limit, account status and every transaction are visible in your BNPL dashboard. You may close your account at any time once the balance is zero.
7. This service is offered only where GAMBER holds the required authorisation in your country.`;

async function countryForUser(userId: string) {
  const [r] = await db.select({ c: schema.countries }).from(schema.memberProfiles).innerJoin(schema.countries, eq(schema.countries.id, schema.memberProfiles.countryId)).where(eq(schema.memberProfiles.userId, userId));
  return r?.c ?? null;
}

async function accountState(userId: string, conn: typeof db | Tx = db) {
  const [acct] = await conn.select().from(schema.bnplAccounts).where(eq(schema.bnplAccounts.userId, userId));
  if (!acct) return null;
  const txs = await conn.select().from(schema.bnplTransactions).where(eq(schema.bnplTransactions.accountId, acct.id)).orderBy(desc(schema.bnplTransactions.createdAt));
  const purchases = txs.filter((t) => t.type === 'purchase');
  const summary = bnplSummary(acct.limitUsdMinor, purchases);
  const open = purchases.filter((p) => p.status === 'open' || p.status === 'overdue');
  return { account: acct, summary, transactions: txs, nextDueDate: open.map((p) => p.dueDate).sort()[0] ?? null, overdue: open.some((p) => p.status === 'overdue') };
}

/* ───────────── Payment integration ───────────── */
setBnplHandler({
  async draw(tx, intent, userId) {
    const country = await countryForUser(userId);
    if (!country || country.bnplMode === 'disabled') throw bad('VIP Credit is not available in your country');
    const m = await activeMembership(userId, tx);
    if (m?.level !== 'vip') throw forbidden('VIP Credit requires an active VIP membership');
    const [acct] = await tx.select().from(schema.bnplAccounts).where(eq(schema.bnplAccounts.userId, userId)).for('update'); // serialises concurrent draws
    if (!acct || acct.status !== 'active') throw forbidden('Your VIP Credit account is not active');
    const purchases = await tx.select().from(schema.bnplTransactions).where(and(eq(schema.bnplTransactions.accountId, acct.id), eq(schema.bnplTransactions.type, 'purchase')));
    const s = bnplSummary(acct.limitUsdMinor, purchases);
    if (purchases.some((p) => p.status === 'overdue')) throw forbidden('Repay your overdue balance before using VIP Credit again');
    const amountUsd = intent.amountUsdMinor ?? 0;
    if (!canDrawCredit(acct.limitUsdMinor, s.outstandingUsdMinor, amountUsd)) {
      throw bad(`Insufficient VIP Credit: available USD ${(s.availableUsdMinor / 100).toFixed(2)}, required USD ${(amountUsd / 100).toFixed(2)}`);
    }
    const days = (await getSettings(tx)).bnpl_repayment_days;
    const due = new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
    await tx.insert(schema.bnplTransactions).values({ accountId: acct.id, type: 'purchase', amountUsdMinor: amountUsd, originalMinor: intent.finalMinor, currency: intent.currency, paymentIntentId: intent.id, dueDate: due, status: 'open' });
    await tx.update(schema.paymentIntents).set({ bnplAccountId: acct.id }).where(eq(schema.paymentIntents.id, intent.id));
    await audit(userId, 'bnpl.purchase', 'bnpl_account', acct.id, { intent: intent.reference, amountUsd, dueDate: due }, undefined, tx);
  },
  async refund(tx, intent, amountMinor) {
    const [p] = await tx.select().from(schema.bnplTransactions).where(and(eq(schema.bnplTransactions.paymentIntentId, intent.id), eq(schema.bnplTransactions.type, 'purchase'))).for('update');
    if (!p) return;
    const usd = Math.min(p.amountUsdMinor, Math.round(amountMinor * Number(intent.fxRate ?? 1)));
    const newAmount = p.amountUsdMinor - usd;
    const repaid = Math.min(p.repaidUsdMinor, newAmount);
    await tx.update(schema.bnplTransactions).set({ amountUsdMinor: newAmount, repaidUsdMinor: repaid, status: newAmount === repaid ? 'repaid' : p.status }).where(eq(schema.bnplTransactions.id, p.id));
    await tx.insert(schema.bnplTransactions).values({ accountId: p.accountId, type: 'adjustment', amountUsdMinor: -usd, status: 'posted', paymentIntentId: intent.id });
  },
});

registerIntentHooks('bnpl_repayment', {
  async onSuccess(tx, i, after) {
    const [acct] = await tx.select().from(schema.bnplAccounts).where(eq(schema.bnplAccounts.id, i.bnplAccountId!)).for('update');
    const open = await tx.select().from(schema.bnplTransactions).where(and(eq(schema.bnplTransactions.accountId, acct.id), eq(schema.bnplTransactions.type, 'purchase'), inArray(schema.bnplTransactions.status, ['open', 'overdue'])));
    const outstanding = open.reduce((s, p) => s + p.amountUsdMinor - p.repaidUsdMinor, 0);
    const applyUsd = Math.min(outstanding, i.amountUsdMinor ?? 0);
    if (applyUsd > 0) {
      for (const a of allocateRepayment(open, applyUsd)) {
        const p = open.find((x) => x.id === a.id)!;
        await tx.update(schema.bnplTransactions).set({ repaidUsdMinor: p.repaidUsdMinor + a.applied, status: a.fullyRepaid ? 'repaid' : p.status }).where(eq(schema.bnplTransactions.id, a.id));
      }
    }
    await tx.insert(schema.bnplTransactions).values({ accountId: acct.id, type: 'repayment', amountUsdMinor: applyUsd, originalMinor: i.finalMinor, currency: i.currency, paymentIntentId: i.id, status: 'posted' });
    // An account suspended only for overdue payment is restored once nothing is overdue.
    const stillOverdue = await tx.select({ id: schema.bnplTransactions.id }).from(schema.bnplTransactions).where(and(eq(schema.bnplTransactions.accountId, acct.id), eq(schema.bnplTransactions.status, 'overdue')));
    if (acct.status === 'suspended' && acct.statusReason === 'Overdue repayment' && !stillOverdue.length) {
      await tx.update(schema.bnplAccounts).set({ status: 'active', statusReason: null, updatedAt: new Date() }).where(eq(schema.bnplAccounts.id, acct.id));
    }
    await audit(i.payerUserId, 'bnpl.repayment', 'bnpl_account', acct.id, { reference: i.reference, appliedUsd: applyUsd }, undefined, tx);
    after.push(() => notify(i.payerUserId!, { type: 'bnpl_repayment', title: 'Repayment received', body: `USD ${(applyUsd / 100).toFixed(2)} applied to your VIP Credit balance.`, link: '/member/bnpl' }));
  },
});

/* ───────────── Jobs ───────────── */
export async function processBnplSchedules() {
  const settings = await getSettings();
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  // Reminders 3 days before due
  const reminders = await db.select({ t: schema.bnplTransactions, a: schema.bnplAccounts }).from(schema.bnplTransactions).innerJoin(schema.bnplAccounts, eq(schema.bnplAccounts.id, schema.bnplTransactions.accountId))
    .where(and(eq(schema.bnplTransactions.status, 'open'), sql`${schema.bnplTransactions.dueDate} <= ${soon}`, sql`${schema.bnplTransactions.reminderSentAt} is null`));
  for (const { t, a } of reminders) {
    await notify(a.userId, { type: 'bnpl_repayment_reminder', title: 'VIP Credit repayment due soon', body: `USD ${((t.amountUsdMinor - t.repaidUsdMinor) / 100).toFixed(2)} is due on ${t.dueDate}. No interest or fees apply.`, link: '/member/bnpl', channels: ['sms', 'email'] });
    await db.update(schema.bnplTransactions).set({ reminderSentAt: new Date() }).where(eq(schema.bnplTransactions.id, t.id));
  }
  // Mark overdue
  const overdue = await db.update(schema.bnplTransactions).set({ status: 'overdue' }).where(and(eq(schema.bnplTransactions.status, 'open'), lt(schema.bnplTransactions.dueDate, today))).returning();
  const accounts = [...new Set(overdue.map((o) => o.accountId))];
  for (const id of accounts) {
    const [a] = await db.select().from(schema.bnplAccounts).where(eq(schema.bnplAccounts.id, id));
    await notify(a.userId, { type: 'bnpl_overdue', title: 'VIP Credit repayment overdue', body: 'Please repay your outstanding balance to keep using VIP Credit.', link: '/member/bnpl', channels: ['sms'] });
    await notifyAdmins('bnpl.manage', { type: 'admin_bnpl_overdue', title: 'Overdue BNPL account', body: `Account ${id.slice(0, 8)} has an overdue repayment.`, link: '/admin/bnpl' });
  }
  // Suspend accounts overdue beyond the grace period
  const cutoff = new Date(Date.now() - settings.bnpl_suspend_after_overdue_days * 86_400_000).toISOString().slice(0, 10);
  const late = await db.selectDistinct({ accountId: schema.bnplTransactions.accountId }).from(schema.bnplTransactions).where(and(eq(schema.bnplTransactions.status, 'overdue'), lt(schema.bnplTransactions.dueDate, cutoff)));
  let suspended = 0;
  for (const { accountId } of late) {
    const r = await db.update(schema.bnplAccounts).set({ status: 'suspended', statusReason: 'Overdue repayment', updatedAt: new Date() }).where(and(eq(schema.bnplAccounts.id, accountId), eq(schema.bnplAccounts.status, 'active'))).returning();
    suspended += r.length;
  }
  return { reminders: reminders.length, overdue: overdue.length, suspended };
}

/* ───────────── Controller ───────────── */
@Controller()
export class BnplController {
  @Get('bnpl')
  async overview(@CurrentUser() u: AuthUser) {
    const settings = await getSettings();
    const country = await countryForUser(u.id);
    const m = await activeMembership(u.id);
    const [app] = await db.select().from(schema.bnplApplications).where(eq(schema.bnplApplications.userId, u.id)).orderBy(desc(schema.bnplApplications.createdAt)).limit(1);
    const state = await accountState(u.id);
    return {
      eligibility: {
        vip: m?.level === 'vip', countryMode: country?.bnplMode ?? 'disabled', available: m?.level === 'vip' && !!country && country.bnplMode !== 'disabled',
        sandbox: country?.bnplMode === 'sandbox',
        message: m?.level !== 'vip' ? 'VIP Credit is available to VIP members only.' : !country || country.bnplMode === 'disabled' ? 'VIP Credit is not yet available in your country while regulatory approval is pending.' : null,
      },
      maxLimitUsdMinor: settings.bnpl_max_limit_usd_minor, repaymentDays: settings.bnpl_repayment_days,
      agreement: { version: settings.bnpl_agreement_version, text: AGREEMENT_TEXT(settings.bnpl_repayment_days, settings.bnpl_agreement_version) },
      application: app ? { id: app.id, status: app.status, requestedLimitUsdMinor: app.requestedLimitUsdMinor, decisionNote: app.decisionNote, createdAt: app.createdAt, decidedAt: app.decidedAt } : null,
      account: state ? { ...state.account, ...state.summary, usedUsdMinor: state.summary.outstandingUsdMinor, nextDueDate: state.nextDueDate, overdue: state.overdue } : null,
      transactions: state?.transactions ?? [],
    };
  }

  @Post('bnpl/apply')
  async apply(@CurrentUser() u: AuthUser, @Body() body: unknown, @Req() req: Request) {
    const settings = await getSettings();
    const d = parse(z.object({ requestedLimitUsd: z.coerce.number().min(5).max(settings.bnpl_max_limit_usd_minor / 100), acceptAgreement: z.literal(true, { message: 'You must accept the credit agreement' }), agreementVersion: z.string() }), body);
    if (d.agreementVersion !== settings.bnpl_agreement_version) throw bad('The agreement has been updated. Please review it again.');
    const m = await activeMembership(u.id);
    if (m?.level !== 'vip') throw forbidden('Only VIP members can apply for VIP Credit');
    const country = await countryForUser(u.id);
    if (!country || country.bnplMode === 'disabled') throw forbidden('VIP Credit is not available in your country yet');
    const [existing] = await db.select().from(schema.bnplApplications).where(and(eq(schema.bnplApplications.userId, u.id), eq(schema.bnplApplications.status, 'submitted')));
    if (existing) throw conflict('You already have an application under review');
    const [acct] = await db.select().from(schema.bnplAccounts).where(eq(schema.bnplAccounts.userId, u.id));
    if (acct && acct.status !== 'closed') throw conflict('You already have a VIP Credit account');

    const [g] = await db.select().from(schema.guarantors).where(eq(schema.guarantors.userId, u.id));
    const months = Math.max(0, Math.floor((Date.now() - +new Date(m.membership.issuedAt)) / (30 * 86_400_000)));
    const threeMonthsAgo = calendarPeriod(new Date(Date.now() - 62 * 86_400_000)).start;
    const refunds = await db.execute<{ n: string }>(sql`select count(*) as n from payment_intents where payer_user_id = ${u.id} and status in ('refunded','partially_refunded')`);
    const requestedUsdMinor = Math.round(d.requestedLimitUsd * 100);
    const assessment = assessCredit({
      monthlySalaryUsdMinor: await memberSalaryUsdMinor(u.id), monthsAsMember: months, vipActive: true, hasGuarantor: !!g?.consentGivenAt, guarantorVerified: !!g?.verifiedAt,
      qualifyingSpend3mUsdMinor: await qualifyingSpendUsd(u.id, threeMonthsAgo, new Date()), refundsOrChargebacks: Number(refunds.rows[0].n), requestedUsdMinor,
    });
    const [app] = await db.insert(schema.bnplApplications).values({ userId: u.id, requestedLimitUsdMinor: requestedUsdMinor, assessment, riskScore: assessment.score, agreementVersion: d.agreementVersion, agreementAcceptedAt: new Date() }).returning();
    await audit(u.id, 'bnpl.applied', 'bnpl_application', app.id, { requestedUsdMinor, score: assessment.score }, ipOf(req));
    await notifyAdmins('bnpl.manage', { type: 'admin_bnpl_application', title: 'New VIP Credit application', body: `Risk score ${assessment.score} (${assessment.recommendation}).`, link: '/admin/bnpl' });
    return { id: app.id, status: app.status };
  }

  /** Starts a repayment: creates a payment intent in the member's local currency for the chosen USD amount. */
  @Post('bnpl/repay')
  async repay(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const d = parse(z.object({ amountUsd: z.coerce.number().positive().optional(), full: z.boolean().optional() }), body);
    const state = await accountState(u.id);
    if (!state) throw notFound('VIP Credit account');
    const outstanding = state.summary.outstandingUsdMinor;
    if (outstanding <= 0) throw bad('You have no outstanding balance');
    const usd = d.full || !d.amountUsd ? outstanding : Math.round(d.amountUsd * 100);
    if (usd > outstanding) throw bad(`The outstanding balance is USD ${(outstanding / 100).toFixed(2)}`);
    const country = await countryForUser(u.id);
    const currency = country?.code === 'KE' ? 'KES' : 'USD';
    const rate = await currentRate(currency);
    const local = currency === 'USD' ? usd : Math.ceil(fromUsdMinor(usd, currency, rate.usdPerUnit) * 1.0001); // round up so the USD value covers the balance
    const intent = await db.transaction((tx) => createIntent(tx, { kind: 'bnpl_repayment', source: 'online', status: 'awaiting_member', payerUserId: u.id, business: null, currency, originalMinor: local, description: `VIP Credit repayment (USD ${(usd / 100).toFixed(2)})`, links: { bnplAccountId: state.account.id }, ttlMinutes: 30 }));
    return { paymentReference: intent.reference, currency, amountMinor: local, usdMinor: usd };
  }

  @Post('bnpl/close') @HttpCode(200)
  async close(@CurrentUser() u: AuthUser) {
    const state = await accountState(u.id);
    if (!state) throw notFound('VIP Credit account');
    if (state.summary.outstandingUsdMinor > 0) throw bad('Repay your balance before closing the account');
    await db.update(schema.bnplAccounts).set({ status: 'closed', statusReason: 'Closed by member', updatedAt: new Date() }).where(eq(schema.bnplAccounts.id, state.account.id));
    await audit(u.id, 'bnpl.closed', 'bnpl_account', state.account.id);
    return { ok: true };
  }

  /* ── Administration ── */
  @Perms('bnpl.manage') @Get('admin/bnpl')
  async dashboard() {
    const totals = await db.execute(sql`
      select
        (select coalesce(sum(limit_usd_minor),0) from bnpl_accounts where status <> 'closed')::bigint as approved_limit_usd_minor,
        (select coalesce(sum(amount_usd_minor),0) from bnpl_transactions where type = 'purchase')::bigint as total_used_usd_minor,
        (select coalesce(sum(amount_usd_minor - repaid_usd_minor),0) from bnpl_transactions where type='purchase' and status in ('open','overdue'))::bigint as outstanding_usd_minor,
        (select coalesce(sum(amount_usd_minor),0) from bnpl_transactions where type = 'repayment')::bigint as total_repaid_usd_minor,
        (select coalesce(sum(amount_usd_minor - repaid_usd_minor),0) from bnpl_transactions where type='purchase' and status = 'overdue')::bigint as overdue_usd_minor,
        (select count(distinct account_id) from bnpl_transactions where status = 'overdue')::int as overdue_accounts,
        (select count(*) from bnpl_accounts where status = 'active')::int as active_accounts,
        (select count(*) from bnpl_accounts where status = 'suspended')::int as suspended_accounts,
        (select count(*) from bnpl_accounts where status = 'defaulted')::int as defaulted_accounts,
        (select count(*) from bnpl_applications where status = 'submitted')::int as pending_applications`);
    const applications = await db.select({ a: schema.bnplApplications, name: schema.users.fullName, memberNumber: schema.memberProfiles.memberNumber }).from(schema.bnplApplications)
      .innerJoin(schema.users, eq(schema.users.id, schema.bnplApplications.userId)).innerJoin(schema.memberProfiles, eq(schema.memberProfiles.userId, schema.bnplApplications.userId))
      .orderBy(desc(schema.bnplApplications.createdAt)).limit(100);
    const accounts = await db.execute(sql`
      select a.*, u.full_name, mp.member_number,
        coalesce((select sum(amount_usd_minor - repaid_usd_minor) from bnpl_transactions t where t.account_id = a.id and t.type='purchase' and t.status in ('open','overdue')),0)::bigint as outstanding_usd_minor,
        (select min(due_date) from bnpl_transactions t where t.account_id = a.id and t.type='purchase' and t.status in ('open','overdue')) as next_due,
        exists(select 1 from bnpl_transactions t where t.account_id = a.id and t.status = 'overdue') as overdue
      from bnpl_accounts a join users u on u.id = a.user_id join member_profiles mp on mp.user_id = a.user_id order by a.created_at desc limit 500`);
    const risk = await db.execute(sql`select case when risk_score >= 60 then 'low' when risk_score >= 40 then 'medium' else 'high' end as band, count(*)::int as n, status from bnpl_applications group by band, status`);
    const countries = await db.select({ code: schema.countries.code, name: schema.countries.name, bnplMode: schema.countries.bnplMode, bnplLicenseRef: schema.countries.bnplLicenseRef }).from(schema.countries);
    return { totals: totals.rows[0], applications, accounts: accounts.rows, riskReport: risk.rows, countries };
  }

  @Perms('bnpl.manage') @Get('admin/bnpl/accounts/:id')
  async accountDetail(@Param('id') id: string) {
    const [a] = await db.select().from(schema.bnplAccounts).where(eq(schema.bnplAccounts.id, id));
    if (!a) throw notFound('Account');
    return accountState(a.userId);
  }

  @Perms('bnpl.manage') @Post('admin/bnpl/applications/:id/decision')
  async decide(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const settings = await getSettings();
    const d = parse(z.object({ decision: z.enum(['approve', 'reject']), limitUsd: z.coerce.number().min(1).max(settings.bnpl_max_limit_usd_minor / 100).optional(), note: z.string().trim().max(1000).optional() }), body);
    const res = await db.transaction(async (tx) => {
      const [app] = await tx.select().from(schema.bnplApplications).where(eq(schema.bnplApplications.id, id)).for('update');
      if (!app) throw notFound('Application');
      if (app.status !== 'submitted') throw bad('Application already decided');
      if (app.userId === u.id) throw forbidden('You cannot decide your own application');
      if (d.decision === 'approve') {
        const m = await activeMembership(app.userId, tx);
        if (m?.level !== 'vip') throw bad('Applicant is no longer a VIP member');
        const limit = Math.round((d.limitUsd ?? settings.bnpl_default_limit_usd_minor / 100) * 100);
        await tx.update(schema.bnplApplications).set({ status: 'approved', decidedBy: u.id, decidedAt: new Date(), decisionNote: d.note }).where(eq(schema.bnplApplications.id, id));
        await tx.insert(schema.bnplAccounts).values({ userId: app.userId, applicationId: id, limitUsdMinor: limit, agreementVersion: app.agreementVersion })
          .onConflictDoUpdate({ target: schema.bnplAccounts.userId, set: { applicationId: id, limitUsdMinor: limit, status: 'active', statusReason: null, agreementVersion: app.agreementVersion, updatedAt: new Date() } });
        await notify(app.userId, { type: 'bnpl_approved', title: 'VIP Credit approved', body: `Your VIP Credit limit is USD ${(limit / 100).toFixed(2)}. Repay each purchase within ${settings.bnpl_repayment_days} days. No interest or fees.`, link: '/member/bnpl', channels: ['sms', 'email'] }, tx);
        return { status: 'approved', limit };
      }
      await tx.update(schema.bnplApplications).set({ status: 'rejected', decidedBy: u.id, decidedAt: new Date(), decisionNote: d.note }).where(eq(schema.bnplApplications.id, id));
      await notify(app.userId, { type: 'bnpl_rejected', title: 'VIP Credit application', body: d.note ?? 'Your application was not approved at this time.', link: '/member/bnpl' }, tx);
      return { status: 'rejected' };
    });
    await audit(u.id, `bnpl.application_${res.status}`, 'bnpl_application', id, { ...d }, ipOf(req));
    return res;
  }

  @Perms('bnpl.manage') @Post('admin/bnpl/accounts/:id/status')
  async setStatus(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const settings = await getSettings();
    const d = parse(z.object({ status: z.enum(['active', 'suspended', 'defaulted', 'closed']).optional(), limitUsd: z.coerce.number().min(0).max(settings.bnpl_max_limit_usd_minor / 100).optional(), reason: z.string().trim().min(3).max(500) }), body);
    const [a] = await db.select().from(schema.bnplAccounts).where(eq(schema.bnplAccounts.id, id));
    if (!a) throw notFound('Account');
    if (d.status === 'closed') {
      const s = await accountState(a.userId);
      if (s!.summary.outstandingUsdMinor > 0) throw bad('Cannot close an account with an outstanding balance');
    }
    const set: any = { updatedAt: new Date(), statusReason: d.reason };
    if (d.status) set.status = d.status;
    if (d.limitUsd !== undefined) set.limitUsdMinor = Math.round(d.limitUsd * 100);
    await db.update(schema.bnplAccounts).set(set).where(eq(schema.bnplAccounts.id, id));
    await audit(u.id, 'bnpl.account_updated', 'bnpl_account', id, d, ipOf(req));
    await notify(a.userId, { type: 'bnpl_account_update', title: 'VIP Credit account updated', body: `${d.status ? `Status: ${d.status}. ` : ''}${d.limitUsd !== undefined ? `Limit: USD ${d.limitUsd.toFixed(2)}. ` : ''}${d.reason}`, link: '/member/bnpl' });
    return { ok: true };
  }

  @Perms('bnpl.manage') @Get('admin/bnpl/repayments')
  async repayments() {
    return db.select({ t: schema.bnplTransactions, name: schema.users.fullName }).from(schema.bnplTransactions)
      .innerJoin(schema.bnplAccounts, eq(schema.bnplAccounts.id, schema.bnplTransactions.accountId)).innerJoin(schema.users, eq(schema.users.id, schema.bnplAccounts.userId))
      .where(eq(schema.bnplTransactions.type, 'repayment')).orderBy(desc(schema.bnplTransactions.createdAt)).limit(300);
  }
}
