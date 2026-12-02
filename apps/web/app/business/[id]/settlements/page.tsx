'use client';
import { useBusiness } from '@/components/role-shells';
import { Badge, Card, Loading, Notice, PageHeader, Stat, Table } from '@/components/ui';
import { date, dateTime, money } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Settlements() {
  const { id } = useBusiness();
  const { data } = useApi(`/businesses/${id}/settlements`);
  if (!data) return <Loading />;
  const c = data.balance.currency;
  return (
    <>
      <PageHeader title="Settlements" subtitle="Your sales, minus platform commission, payment fees and refunds, paid out to your verified account." />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Total payable balance" value={money(data.balance.payableMinor, c)} tone="brown" />
        <Stat label="In pending settlements" value={money(data.balance.inSettlementMinor, c)} />
        <Stat label="Not yet settled" value={money(data.balance.payableMinor - data.balance.inSettlementMinor, c)} />
      </div>
      <div className="my-4"><Notice>Settlements are prepared by GAMBER finance, approved by a second administrator, then paid to your verified bank or mobile-money account.</Notice></div>
      <Card title="Settlement history" pad={false}><div className="p-2"><Table rows={data.settlements} empty="No settlements yet" columns={[
        { key: 'n', label: 'Settlement', render: (s: any) => <><div className="font-mono text-xs">{s.settlementNumber}</div><div className="text-xs text-ink/50">{date(s.periodStart)} – {date(s.periodEnd)}</div></> },
        { key: 't', label: 'Txns', render: (s: any) => s.transactionCount },
        { key: 'g', label: 'Sales', render: (s: any) => money(s.grossMinor, s.currency) },
        { key: 'c', label: 'Commission', render: (s: any) => `−${money(s.commissionMinor, s.currency)}` },
        { key: 'f', label: 'Fees', render: (s: any) => `−${money(s.feeMinor, s.currency)}` },
        { key: 'r', label: 'Refunds', render: (s: any) => `−${money(s.refundMinor, s.currency)}` },
        { key: 'net', label: 'Payable', render: (s: any) => <b>{money(s.netMinor, s.currency)}</b> },
        { key: 's', label: 'Status', render: (s: any) => <><Badge status={s.status} />{s.paidAt && <div className="text-xs text-ink/50">{dateTime(s.paidAt)} · {s.payoutReference}</div>}</> },
        { key: 'd', label: '', render: (s: any) => <a className="link text-xs" href={`/api/settlements/${s.id}/statement.csv`}>Statement</a> },
      ]} /></div></Card>
    </>
  );
}
