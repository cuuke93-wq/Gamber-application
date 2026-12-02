'use client';
import Link from 'next/link';
import { PublicShell } from '@/components/shell';
import { MembershipCard } from '@/components/brand';
import { Checklist, CtaBand, FeatureGrid, PageHero, Section, Steps } from '@/components/marketing';
import { Progress } from '@/components/ui';
import { usd } from '@/lib/format';
import { useApi, useAuth } from '@/lib/hooks';

/** Live progress for a signed-in, approved member — the same /membership/vip-progress endpoint the app dashboard uses. */
function MyProgress() {
  const { data: v, error } = useApi('/membership/vip-progress');
  if (error || !v) return null;
  const vip = v.level === 'vip';
  return (
    <section className="mx-auto max-w-7xl px-4 pt-10">
      <div className="card flex flex-wrap items-center gap-6 p-6">
        <div className="min-w-[220px] flex-1">
          <div className="label">Your progress · {v.period}</div>
          <div className="mt-1 font-display text-2xl font-bold">{vip ? 'You are a VIP member ★' : `${usd(v.remainingUsdMinor)} to go`}</div>
          <div className="mt-3"><Progress value={v.percent} tone="gold" /></div>
          <div className="mt-2 text-sm text-ink/60 dark:text-chalk/60">{usd(v.qualifyingUsdMinor)} of {usd(v.thresholdUsdMinor)} qualifying purchases this month</div>
        </div>
        <Link href="/member/vip" className="btn-primary">Open VIP tracker</Link>
      </div>
    </section>
  );
}

export default function VipMembershipPage() {
  const { me } = useAuth();
  const approvedMember = me?.accountType === 'member' && me.member?.applicationStatus === 'approved';
  return (
    <PublicShell>
      <PageHero dark eyebrow="VIP membership" title="Earned, not bought."
        lead="Complete USD 300 equivalent of settled purchases in one calendar month and GAMBER upgrades you to VIP: 10% off eligible categories, hotel and hospital privileges, VIP-only offers and access to VIP Credit."
        actions={me ? <Link href="/member/vip" className="btn-secondary !bg-chalk !text-hide px-6 py-3 text-base">Check my progress</Link> : <><Link href="/register" className="btn-secondary !bg-chalk !text-hide px-6 py-3 text-base">Join GAMBER</Link><Link href="/login" className="btn-ghost px-6 py-3 text-base !text-chalk">Sign in</Link></>}
        aside={<div className="w-full max-w-sm"><MembershipCard card={{ fullName: 'Your name here', memberNumber: 'GXXX-0000', level: 'vip', status: 'active' }} showQr={false} /></div>} />

      {approvedMember && <MyProgress />}

      <Section eyebrow="VIP benefits" title="What VIP unlocks">
        <FeatureGrid items={[
          ['%', '10% eligible discount', 'At coffee shops, groceries, supermarkets, cosmetics, pharmacies, restaurants and other approved categories.'],
          ['🛏', 'Hotel privileges', 'Benefits agreed with each hotel, such as late checkout or a room upgrade when available.'],
          ['✚', 'Hospital privileges', 'Agreed services such as a dedicated reception desk. Never free treatment, and never ahead of clinical priority.'],
          ['★', 'VIP-only promotions', 'Offers from participating businesses that only VIP members can see and use.'],
          ['💳', 'VIP Credit (BNPL)', 'Apply separately for a revolving limit, initially up to USD 50. No interest, no fees. Only where GAMBER is authorised.'],
          ['?', 'Priority support', 'Your support tickets go to the front of the queue, and you carry the VIP card.'],
        ]} />
      </Section>

      <Section eyebrow="Qualification" title="How qualification works">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="card p-6 text-ink/85 dark:text-chalk/85"><Checklist items={['USD 300 equivalent of settled purchases within one calendar month', 'Purchases in SOS and KES count at the exchange rate recorded on each payment', 'Cancelled, refunded, reversed or unsettled purchases do not count', 'Your account must be an approved, active membership', 'Depending on GAMBER policy, the upgrade is automatic or reviewed by our team']} /></div>
          <div className="card p-6"><div className="font-display text-lg font-bold">Fair and transparent</div><p className="mt-2 text-sm text-ink/70 dark:text-chalk/70">Qualification is calculated by GAMBER&apos;s servers from verified payments — not from receipts or screenshots. Your tracker shows exactly which month you are in, how much counts and what remains.</p></div>
        </div>
      </Section>

      <Section eyebrow="VIP Credit" title="Buy now, pay later — responsibly">
        <Steps items={[['Become VIP', 'Only VIP members can apply.'], ['Apply separately', 'A transparent assessment and an admin decision. Approval is not automatic.'], ['Shop with your limit', 'Initially up to USD 50, used at participating businesses.'], ['Repay in 30 days', 'Repay on time to restore your limit. No interest, no fees.']]} />
        <p className="mt-4 text-sm text-ink/60 dark:text-chalk/60">VIP Credit is switched on only in countries where GAMBER holds the required legal and regulatory authorisation. Until then it is not offered.</p>
      </Section>

      {!me && <CtaBand title="Start your journey to VIP" lead="Join as a Standard member today — every purchase counts towards VIP."><Link href="/register" className="btn-secondary !bg-chalk !text-hide px-6 py-3">Join GAMBER</Link></CtaBand>}
    </PublicShell>
  );
}
