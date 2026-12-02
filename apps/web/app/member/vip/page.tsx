'use client';
import { Badge, Card, Loading, PageHeader, Progress, Stat, Table } from '@/components/ui';
import { date, dateTime, humanize, usd } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function VipPage() {
  const { data: v } = useApi('/membership/vip-progress');
  if (!v) return <Loading />;
  const vip = v.level === 'vip';
  return (
    <>
      <PageHeader title="VIP progress" subtitle={`Qualify by completing ${usd(v.thresholdUsdMinor)} of settled purchases in one calendar month.`} />
      <div className="rounded-3xl p-6 text-chalk sm:p-8" style={{ background: 'linear-gradient(135deg,#1F1A16,#5a3018)' }}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div><div className="text-sm uppercase tracking-widest text-acacia">Current level</div><div className="font-display text-4xl font-bold">{vip ? 'VIP ★' : 'Standard'}</div></div>
          {vip && <div className="text-right text-sm text-chalk/80">VIP since {date(v.vipSince)}<br />{v.expiresAt ? `Valid until ${date(v.expiresAt)}` : 'Permanent'}</div>}
        </div>
        <div className="mt-8">
          <div className="mb-2 flex justify-between text-sm"><span>{v.period} qualifying purchases</span><span className="font-bold">{v.percent}%</span></div>
          <Progress value={v.percent} tone="gold" />
        </div>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Monthly target" value={usd(v.thresholdUsdMinor)} />
        <Stat label="Qualifying spend" value={usd(v.qualifyingUsdMinor)} />
        <Stat label="Remaining" value={usd(v.remainingUsdMinor)} />
        <Stat label="Eligibility" value={v.eligible ? 'Eligible' : 'Not yet'} tone={v.eligible ? 'brown' : undefined} />
      </div>
      <p className="mt-3 text-sm text-ink/60">Purchases in SOS and KES count at the exchange rate recorded at the time of payment. Cancelled, refunded, reversed or unsettled purchases do not count. Upgrade policy: {v.approvalPolicy === 'auto' ? 'automatic' : 'reviewed by GAMBER'}; VIP validity: {v.validityPolicy}.</p>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Upgrade history"><Table rows={v.history} columns={[{ key: 'd', label: 'Date', render: (r: any) => dateTime(r.createdAt) }, { key: 't', label: 'Change', render: (r: any) => `${humanize(r.fromLevel ?? 'new')} → ${humanize(r.toLevel)}` }, { key: 'reason', label: 'Reason' }]} /></Card>
        <Card title="Monthly qualifications"><Table rows={v.qualifications} empty="No qualifying months yet" columns={[{ key: 'period', label: 'Month' }, { key: 'q', label: 'Spend', render: (r: any) => usd(r.qualifyingUsdMinor) }, { key: 's', label: 'Result', render: (r: any) => <Badge status={r.status} /> }]} /></Card>
      </div>
    </>
  );
}
