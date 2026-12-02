'use client';
import { Badge, Card, PageHeader, Table } from '@/components/ui';
import { useApi } from '@/lib/hooks';

export default function HospitalsAdmin() {
  const { data } = useApi('/admin/hospitals');
  return (
    <>
      <PageHeader title="Hospital management & queue monitoring" subtitle="Today's activity across all hospitals and clinics." />
      <Card pad={false}><div className="p-2"><Table rows={data} columns={[
        { key: 'name', label: 'Hospital' }, { key: 'city', label: 'City' }, { key: 's', label: 'Status', render: (h: any) => <Badge status={h.status} /> },
        { key: 'doctors', label: 'Doctors' }, { key: 'today', label: 'Appointments today' }, { key: 'waiting', label: 'Waiting now' }, { key: 'completed', label: 'Seen today' },
        { key: 'no_shows_30d', label: 'No-shows (30d)' },
        { key: 'd', label: 'Live screen', render: (h: any) => <a className="link text-sm" href={`/display/${h.display_token}`} target="_blank" rel="noreferrer">Open</a> },
      ]} /></div></Card>
    </>
  );
}
