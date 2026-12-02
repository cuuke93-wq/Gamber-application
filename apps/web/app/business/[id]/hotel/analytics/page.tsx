'use client';
import { useBusiness } from '@/components/role-shells';
import { Bars, Card, Loading, PageHeader, Stat, Table } from '@/components/ui';
import { money } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function HotelAnalytics() {
  const { id, business } = useBusiness();
  const { data } = useApi(`/businesses/${id}/hotel/analytics`);
  if (!data || !business) return <Loading />;
  const occ = data.occupancy.map((o: any) => ({ label: String(o.night).slice(0, 10), value: o.total ? Math.round((o.occupied / o.total) * 100) : 0 }));
  const avgOcc = occ.length ? Math.round(occ.reduce((a: number, o: any) => a + o.value, 0) / occ.length) : 0;
  return (
    <>
      <PageHeader title="Hotel analytics" subtitle="Last 30 days" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Average occupancy" value={`${avgOcc}%`} tone="brown" /><Stat label="Bookings" value={data.totals.bookings} />
        <Stat label="Room revenue" value={money(data.totals.revenue_minor, business.currency)} /><Stat label="Avg. stay" value={`${Number(data.totals.avg_nights).toFixed(1)} nights`} hint={`${data.totals.cancelled} cancelled`} />
      </div>
      <Card title="Occupancy %" className="mt-6"><Bars data={occ} format={(v) => `${v}%`} /></Card>
      <Card title="By room type" className="mt-6"><Table rows={data.byType} columns={[{ key: 'name', label: 'Room type' }, { key: 'bookings', label: 'Bookings' }, { key: 'r', label: 'Revenue', render: (r: any) => money(r.revenue_minor, business.currency) }]} /></Card>
    </>
  );
}
