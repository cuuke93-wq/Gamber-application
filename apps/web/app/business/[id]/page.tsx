'use client';
import Link from 'next/link';
import { useBusiness } from '@/components/role-shells';
import { Badge, Bars, Card, Loading, Notice, PageHeader, Stat, Table } from '@/components/ui';
import { money } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function BusinessDashboard() {
  const { id, business, can } = useBusiness();
  const a = useApi(business && can('reports.view') ? `/businesses/${id}/analytics` : null);
  const detail = useApi(business && can('settings.manage') ? `/businesses/${id}/manage` : null);
  if (!business) return <Loading />;
  const c = business.currency;

  if (business.status !== 'approved') {
    const docs = new Set((detail.data?.documents ?? []).map((d: any) => d.docType));
    return (
      <>
        <PageHeader title={business.name} subtitle="Business verification" action={<Badge status={business.status} />} />
        {detail.data?.reviewNote && <div className="mb-4"><Notice tone="warning">Reviewer note: {detail.data.reviewNote}</Notice></div>}
        <Card title="Verification checklist">
          {[['Business information', true], ['Registration certificate', docs.has('registration_certificate')], ['Business licence', docs.has('license')], ['Owner identification', docs.has('owner_id')], ['Settlement details (bank / mobile money)', !!detail.data?.finance?.bankName || !!detail.data?.finance?.paymentProviderDetails]].map(([l, ok]) => (
            <div key={l as string} className="flex items-center gap-3 border-b border-chalk-200 py-2.5 last:border-0 dark:border-white/10"><span className={ok ? 'text-success' : 'text-ink/30'}>{ok ? '✓' : '○'}</span>{l}</div>
          ))}
          <Link href={`/business/${id}/profile`} className="btn-primary mt-5">Complete documents</Link>
          <p className="mt-3 text-sm text-ink/60">Once approved you can publish products, accept QR payments and receive settlements.</p>
        </Card>
      </>
    );
  }

  const d = a.data;
  return (
    <>
      <PageHeader title={business.name} subtitle={<>Merchant code <span className="font-mono">{business.code}</span></>} action={can('pos.charge') && <Link href={`/business/${id}/qr`} className="btn-primary">⌗ New QR payment</Link>} />
      {!can('reports.view') ? <Notice>Use the menu to access the tools your role allows.</Notice> : !d ? <Loading /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Today's sales" value={money(d.today, c)} tone="brown" />
            <Stat label="This week" value={money(d.week, c)} />
            <Stat label="This month" value={money(d.month, c)} />
            <Stat label="Total sales" value={money(d.total_sales, c)} hint={`${d.transactions} transactions`} />
            <Stat label="Balance due to you" value={money(d.balance.payableMinor - d.balance.inSettlementMinor, c)} hint={d.balance.inSettlementMinor ? `${money(d.balance.inSettlementMinor, c)} in settlement` : undefined} tone="dark" />
            <Stat label="Platform commission" value={money(d.commission, c)} />
            <Stat label="Member discounts given" value={money(d.discounts_given, c)} hint={`${d.vip_transactions} VIP transactions`} />
            <Stat label="Active orders" value={d.active_orders} hint={`${d.products} products · ${d.services} services`} />
          </div>
          {(business.kind === 'hospital' || business.kind === 'hotel') && (
            <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {business.kind === 'hospital' && <Stat label="Upcoming appointments" value={d.upcoming_appointments} />}
              {business.kind === 'hotel' && <Stat label="Upcoming reservations" value={d.upcoming_reservations} />}
              <Stat label="Open bookings" value={d.open_bookings} />
            </div>
          )}
          <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
            <Card title="Sales – last 30 days"><Bars data={d.daily.map((x: any) => ({ label: x.day.slice(5), value: Number(x.sales) }))} format={(v) => money(v, c)} /></Card>
            <Card title="Top products">
              <Table rows={d.topProducts} empty="No product sales yet" columns={[{ key: 'name', label: 'Product' }, { key: 'qty', label: 'Qty' }, { key: 'r', label: 'Revenue', render: (r: any) => money(r.revenue, c) }]} />
            </Card>
          </div>
          <Card title="Recent settlements" className="mt-6" action={<Link href={`/business/${id}/settlements`} className="link text-sm">All</Link>}>
            <Table rows={d.settlements} empty="No settlements yet" columns={[{ key: 'settlementNumber', label: 'Number' }, { key: 'n', label: 'Net', render: (r: any) => money(r.netMinor, r.currency) }, { key: 's', label: 'Status', render: (r: any) => <Badge status={r.status} /> }]} />
          </Card>
        </>
      )}
    </>
  );
}
