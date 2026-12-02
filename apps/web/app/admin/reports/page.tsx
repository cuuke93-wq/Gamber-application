'use client';
import { Card, Loading, PageHeader, Table } from '@/components/ui';
import { humanize, money, usd } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Reports() {
  const { data: r } = useApi('/admin/reports');
  if (!r) return <Loading />;
  const csv = (rows: any[], name: string) => {
    if (!rows.length) return;
    const keys = Object.keys(rows[0]);
    const blob = new Blob([[keys.join(','), ...rows.map((x) => keys.map((k) => JSON.stringify(x[k] ?? '')).join(','))].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${name}.csv`; a.click();
  };
  const section = (title: string, rows: any[], cols: any[], name: string) => <Card title={title} action={<button className="link text-sm" onClick={() => csv(rows, name)}>CSV</button>}><Table rows={rows} columns={cols} /></Card>;
  return (
    <>
      <PageHeader title="Reports" subtitle="Last 30 days. Export any table to CSV." />
      <div className="grid gap-6 lg:grid-cols-2">
        {section('Transactions by type & status', r.transactionsByKind, [{ key: 'k', label: 'Type', render: (x: any) => humanize(x.kind) }, { key: 's', label: 'Status', render: (x: any) => humanize(x.status) }, { key: 'n', label: 'Count' }, { key: 'u', label: 'USD', render: (x: any) => usd(x.usd_minor) }], 'transactions')}
        {section('Sales by city', r.salesByCity, [{ key: 'city', label: 'City' }, { key: 'n', label: 'Transactions' }, { key: 'u', label: 'USD', render: (x: any) => usd(x.usd_minor) }], 'sales-by-city')}
        {section('Sales by currency', r.salesByCurrency, [{ key: 'currency', label: 'Currency' }, { key: 'n', label: 'Transactions' }, { key: 'a', label: 'Amount', render: (x: any) => money(x.amount_minor, x.currency) }, { key: 'u', label: 'USD equiv.', render: (x: any) => usd(x.usd_minor) }], 'sales-by-currency')}
        {section('Member discount savings', r.discountSavings, [{ key: 'l', label: 'Level', render: (x: any) => humanize(x.membership_level ?? 'none') }, { key: 'u', label: 'USD', render: (x: any) => usd(x.usd_minor) }], 'savings')}
        {section('Members by application status', r.membersByStatus, [{ key: 's', label: 'Status', render: (x: any) => humanize(x.application_status) }, { key: 'n', label: 'Count' }], 'members')}
        {section('Approved businesses by category', r.businessesByCategory, [{ key: 'name', label: 'Category' }, { key: 'n', label: 'Count' }], 'businesses')}
      </div>
    </>
  );
}
