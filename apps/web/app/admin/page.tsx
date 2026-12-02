'use client';
import Link from 'next/link';
import { Bars, Card, Loading, Notice, PageHeader, Stat, Table } from '@/components/ui';
import { usd } from '@/lib/format';
import { useApi, useAuth } from '@/lib/hooks';

export default function AdminDashboard() {
  const { me } = useAuth();
  const { data: d, error } = useApi(me?.permissions.includes('reports.view') ? '/admin/dashboard' : null);
  if (!me?.permissions.includes('reports.view')) return <><PageHeader title={`Welcome, ${me?.fullName}`} /><Notice>Use the menu to open the areas your role can access.</Notice></>;
  if (error) return <Notice tone="danger">{error.message}</Notice>;
  if (!d) return <Loading />;
  const queue: [string, number, string][] = [
    ['Member applications', d.pending_applications, '/admin/members?status=pending_review'], ['Business applications', d.pending_businesses, '/admin/businesses?status=pending'],
    ['VIP upgrades to review', d.pending_vip, '/admin/vip'], ['BNPL applications', d.pending_bnpl, '/admin/bnpl'], ['Refund requests', d.pending_refunds, '/admin/payments?tab=refunds'],
    ['Ads awaiting approval', d.pending_ads, '/admin/advertising'], ['Open settlements', d.open_settlements, '/admin/settlements'], ['Open support tickets', d.open_tickets, '/admin/support'],
  ];
  return (
    <>
      <PageHeader title="Platform overview" subtitle="GAMBER · Garowe · Mogadishu · Nairobi" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total members" value={d.total_members} hint={`${d.standard_members} standard · ${d.vip_members} VIP`} tone="brown" />
        <Stat label="Businesses" value={d.approved_businesses} hint={`${d.total_businesses} registered`} />
        <Stat label="Transactions" value={d.total_transactions} hint={`Sales volume ${usd(d.total_sales_usd_minor)}`} />
        <Stat label="Platform revenue" value={usd(d.platform_revenue_usd_minor)} tone="dark" hint="commission + subscriptions + ads" />
        <Stat label="BNPL outstanding" value={usd(d.bnpl_outstanding_usd_minor)} hint="receivable, not revenue" />
        <Stat label="Hospital appointments" value={d.hospital_appointments} hint={`${d.appointments_today} today`} />
        <Stat label="Hotel bookings" value={d.hotel_bookings} />
        <Stat label="Pending verifications" value={d.pending_applications + d.pending_businesses} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <Card title="Sales volume – 14 days (USD)"><Bars data={d.trend.map((t: any) => ({ label: t.day.slice(5), value: Number(t.sales_usd_minor) }))} format={usd} height={180} /></Card>
        <Card title="Action queue">
          {queue.map(([l, n, h]) => <Link key={l} href={h} className="flex items-center justify-between border-b border-chalk-200 py-2 last:border-0 hover:text-hide dark:border-white/10"><span>{l}</span><span className={`min-w-8 rounded-full px-2 text-center text-sm font-bold ${n ? 'bg-hide text-chalk' : 'bg-chalk-200 text-ink/50 dark:bg-white/10'}`}>{n}</span></Link>)}
        </Card>
      </div>
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <Card title="Launch cities"><Table rows={d.byCity} columns={[{ key: 'city', label: 'City' }, { key: 'members', label: 'Approved members' }, { key: 'businesses', label: 'Approved businesses' }]} /></Card>
        <Card title="New member sign-ups – 14 days"><Bars data={d.trend.map((t: any) => ({ label: t.day.slice(5), value: t.signups }))} /></Card>
      </div>
    </>
  );
}
