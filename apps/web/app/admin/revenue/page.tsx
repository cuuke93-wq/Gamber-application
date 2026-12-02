'use client';
import { useState } from 'react';
import { Bars, Card, Input, Loading, Notice, PageHeader, Stat, Table } from '@/components/ui';
import { humanize, usd } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Revenue() {
  const [from, setFrom] = useState(new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10));
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const { data: r } = useApi(`/admin/revenue?from=${from}&to=${to}T23:59:59Z`);
  if (!r) return <Loading />;
  const stream = (s: string) => r.byStream.filter((x: any) => x.stream === s).reduce((a: number, x: any) => a + Number(x.usd_minor), 0);
  const months = [...new Set(r.monthly.map((m: any) => m.month))] as string[];
  const dims: [string, any[]][] = [['Country', r.commissionByCountry], ['City', r.commissionByCity], ['Category', r.commissionByCategory], ['Business', r.commissionByBusiness]];
  return (
    <>
      <PageHeader title="Platform revenue" action={<><Input type="date" className="!w-auto" value={from} onChange={(e) => setFrom(e.target.value)} /><Input type="date" className="!w-auto" value={to} onChange={(e) => setTo(e.target.value)} /></>} />
      <Notice>{r.note}</Notice>
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Total revenue" value={usd(r.totalRevenueUsdMinor)} tone="dark" /><Stat label="Commissions" value={usd(stream('COMMISSION'))} /><Stat label="Subscriptions" value={usd(stream('SUBSCRIPTIONS'))} /><Stat label="Advertising & promotions" value={usd(stream('ADVERTISING'))} />
        <Stat label="Customer sales (not revenue)" value={usd(r.salesVolume.gross_sales_usd_minor)} hint={`${r.salesVolume.transactions} transactions`} />
      </div>
      <Card title="Monthly revenue (USD)" className="mt-6"><Bars height={180} data={months.map((m) => ({ label: m, value: r.monthly.filter((x: any) => x.month === m).reduce((a: number, x: any) => a + Number(x.usd_minor), 0) }))} format={usd} /></Card>
      <Card title="By stream and currency" className="mt-6"><Table rows={r.byStream} columns={[{ key: 's', label: 'Stream', render: (x: any) => humanize(x.stream.toLowerCase()) }, { key: 'currency', label: 'Currency' }, { key: 'a', label: 'Amount', render: (x: any) => `${x.currency} ${(Number(x.amount_minor) / 100).toFixed(2)}` }, { key: 'u', label: 'USD', render: (x: any) => usd(x.usd_minor) }]} /></Card>
      <div className="mt-6 grid gap-6 md:grid-cols-2">{dims.map(([label, rows]) => <Card key={label} title={`Commission by ${label.toLowerCase()}`}><Table rows={rows} empty="No data" columns={[{ key: 'label', label }, { key: 'transactions', label: 'Txns' }, { key: 'u', label: 'USD', render: (x: any) => usd(x.usd_minor) }]} /></Card>)}</div>
    </>
  );
}
