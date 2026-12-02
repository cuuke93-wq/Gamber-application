'use client';
import { useState } from 'react';
import { useBusiness } from '@/components/role-shells';
import { Badge, Button, Card, Input, Loading, PageHeader, Table } from '@/components/ui';
import { post } from '@/lib/api';
import { addDays, today } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

/** Appointment management: view by day, cancel, reschedule from the reception console. */
export default function Appointments() {
  const { id } = useBusiness();
  const [date, setDate] = useState(today());
  const { data, reload } = useApi(`/businesses/${id}/queue?date=${date}`);
  const doctors = useApi(`/businesses/${id}/doctors`);
  const { busy, run } = useAction();
  if (!data || !doctors.data) return <Loading />;
  const docName = (did: string) => doctors.data.find((d: any) => d.id === did)?.fullName;
  const rows = data.tickets.filter((t: any) => !t.walkIn);
  return (
    <>
      <PageHeader title="Appointments" action={<><Button variant="secondary" onClick={() => setDate(addDays(date, -1))}>←</Button><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="!w-auto" /><Button variant="secondary" onClick={() => setDate(addDays(date, 1))}>→</Button></>} />
      <Card pad={false}><div className="p-2"><Table rows={rows} empty="No appointments on this day" columns={[
        { key: 't', label: 'Time', render: (t: any) => t.slotTime },
        { key: 'q', label: 'Queue', render: (t: any) => <b>{t.code}</b> },
        { key: 'd', label: 'Doctor', render: (t: any) => docName(t.doctorId) },
        { key: 'p', label: 'Patient', render: (t: any) => <>{t.patient}{t.vip && <span className="ml-1 rounded bg-acacia/25 px-1 text-[10px] font-bold text-hide">VIP</span>}<div className="text-xs text-ink/50">{t.memberNumber}</div></> },
        { key: 'r', label: 'Booking', render: (t: any) => <span className="font-mono text-xs">{t.bookingRef}</span> },
        { key: 's', label: 'Status', render: (t: any) => <Badge status={t.status} /> },
        { key: 'a', label: '', render: (t: any) => ['waiting', 'arrived'].includes(t.status) ? <div className="flex gap-1">
          <Button variant="secondary" className="px-2 py-1 text-xs" busy={busy} onClick={() => { const d = prompt('New date (YYYY-MM-DD)', date); const s = d && prompt('New time (HH:MM)', t.slotTime); if (d && s) run(async () => { await post(`/appointments/${t.appointmentId}/reschedule`, { date: d, slotTime: s }); reload(); }, 'Rescheduled'); }}>Reschedule</Button>
          <Button variant="danger" className="px-2 py-1 text-xs" busy={busy} onClick={() => confirm('Cancel appointment?') && run(async () => { await post(`/appointments/${t.appointmentId}/cancel`); reload(); }, 'Cancelled')}>Cancel</Button>
        </div> : null },
      ]} /></div></Card>
    </>
  );
}
