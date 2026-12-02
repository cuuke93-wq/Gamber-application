'use client';
import { useBusiness } from '@/components/role-shells';
import { Bars, Card, Loading, PageHeader, Stat, Table } from '@/components/ui';
import { humanize, money } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Analytics() {
  const { id, business } = useBusiness();
  const { data: d } = useApi(`/businesses/${id}/analytics`);
  if (!d || !business) return <Loading />;
  const c = d.currency;
  const avg = d.transactions ? Math.round(Number(d.total_sales) / d.transactions) : 0;
  return (
    <>
      <PageHeader title="Business analytics" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total sales (net of refunds)" value={money(d.total_sales, c)} tone="brown" />
        <Stat label="Transactions" value={d.transactions} hint={`avg ${money(avg, c)}`} />
        <Stat label="VIP share" value={d.transactions ? `${Math.round((d.vip_transactions / d.transactions) * 100)}%` : '—'} />
        <Stat label="Discounts given" value={money(d.discounts_given, c)} />
        <Stat label="Commission" value={money(d.commission, c)} />
        <Stat label="Payment fees" value={money(d.fees, c)} />
        <Stat label="Payable balance" value={money(d.balance.payableMinor, c)} tone="dark" />
        <Stat label="This month" value={money(d.month, c)} />
      </div>
      <Card title="Daily sales – 30 days" className="mt-6"><Bars height={180} data={d.daily.map((x: any) => ({ label: x.day, value: Number(x.sales) }))} format={(v) => money(v, c)} /></Card>
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <Card title="Top products"><Table rows={d.topProducts} empty="No product sales" columns={[{ key: 'name', label: 'Product' }, { key: 'qty', label: 'Qty' }, { key: 'r', label: 'Revenue', render: (r: any) => money(r.revenue, c) }]} /></Card>
        <Card title="Sales by channel"><Table rows={d.bySource} columns={[{ key: 's', label: 'Channel', render: (r: any) => humanize(r.source) }, { key: 'n', label: 'Transactions' }, { key: 'a', label: 'Amount', render: (r: any) => money(r.amount, c) }]} /></Card>
      </div>
    </>
  );
}
