'use client';
import { useBusiness } from '@/components/role-shells';
import { Bars, Card, Loading, PageHeader, Stat, Table } from '@/components/ui';
import { humanize } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function HospitalReports() {
  const { id } = useBusiness();
  const { data } = useApi(`/businesses/${id}/hospital/reports`);
  if (!data) return <Loading />;
  const n = (s: string) => Number(data.byStatus.find((x: any) => x.status === s)?.n ?? 0);
  const total = data.byStatus.reduce((a: number, x: any) => a + Number(x.n), 0);
  return (
    <>
      <PageHeader title="Hospital reports" subtitle={`${data.from} → ${data.to}`} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Appointments" value={total} tone="brown" /><Stat label="Completed" value={n('completed')} />
        <Stat label="No-shows" value={n('no_show')} hint={total ? `${Math.round((n('no_show') / total) * 100)}% no-show rate` : undefined} /><Stat label="Cancelled" value={n('cancelled')} />
      </div>
      <Card title="Appointments per day" className="mt-6"><Bars data={data.daily.map((d: any) => ({ label: String(d.date).slice(0, 10), value: d.n }))} /></Card>
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <Card title="By doctor"><Table rows={data.byDoctor} columns={[{ key: 'doctor', label: 'Doctor' }, { key: 'appointments', label: 'Booked' }, { key: 'completed', label: 'Completed' }, { key: 'no_shows', label: 'No-shows' }, { key: 'walk_ins', label: 'Walk-ins' }]} /></Card>
        <Card title="By status"><Table rows={data.byStatus} columns={[{ key: 's', label: 'Status', render: (r: any) => humanize(r.status) }, { key: 'n', label: 'Count' }]} /></Card>
      </div>
    </>
  );
}
