'use client';
import { Badge, Card, PageHeader, Table } from '@/components/ui';
import { money } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function HotelsAdmin() {
  const { data } = useApi('/admin/hotels');
  return (
    <>
      <PageHeader title="Hotel management" />
      <Card pad={false}><div className="p-2"><Table rows={data} columns={[
        { key: 'name', label: 'Hotel' }, { key: 'city', label: 'City' }, { key: 's', label: 'Status', render: (h: any) => <Badge status={h.status} /> },
        { key: 'rooms', label: 'Rooms' }, { key: 'o', label: 'Occupied tonight', render: (h: any) => `${h.occupied_tonight} (${h.rooms ? Math.round((h.occupied_tonight / h.rooms) * 100) : 0}%)` },
        { key: 'upcoming', label: 'Upcoming' }, { key: 'r', label: 'Booking value', render: (h: any) => money(h.revenue_minor, h.currency) },
      ]} /></div></Card>
    </>
  );
}
