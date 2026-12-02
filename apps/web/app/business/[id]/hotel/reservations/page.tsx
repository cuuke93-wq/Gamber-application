'use client';
import { useState } from 'react';
import { useBusiness } from '@/components/role-shells';
import { Badge, Button, Card, PageHeader, Select, Table } from '@/components/ui';
import { patch } from '@/lib/api';
import { date, humanize, money } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

const NEXT: Record<string, [string, string][]> = { pending: [['confirmed', 'Confirm'], ['cancelled', 'Decline']], confirmed: [['checked_in', 'Check in'], ['cancelled', 'Cancel']], checked_in: [['checked_out', 'Check out']] };

export default function Reservations() {
  const { id } = useBusiness();
  const [status, setStatus] = useState('');
  const { data, reload } = useApi(`/businesses/${id}/reservations${status ? `?status=${status}` : ''}`);
  const { busy, run } = useAction();
  return (
    <>
      <PageHeader title="Reservations" action={<Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={['pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled'].map((s) => ({ value: s, label: humanize(s) }))} />} />
      <Card pad={false}><div className="p-2"><Table rows={data} empty="No reservations" columns={[
        { key: 'ref', label: 'Booking', render: (r: any) => <><div className="font-mono text-xs">{r.r.bookingRef}</div><div className="text-xs text-ink/50">{r.memberNumber}{r.level === 'vip' && <span className="ml-1 rounded bg-acacia/25 px-1 text-[10px] font-bold text-hide">VIP</span>}</div></> },
        { key: 'g', label: 'Guest', render: (r: any) => <>{r.r.guestName}<div className="text-xs text-ink/50">{r.r.guestPhone} · {r.r.guests} guest(s)</div></> },
        { key: 'room', label: 'Room', render: (r: any) => `${r.roomType} · ${r.room}` },
        { key: 'd', label: 'Stay', render: (r: any) => `${date(r.r.checkIn)} → ${date(r.r.checkOut)} (${r.r.nights}n)` },
        { key: 't', label: 'Total', render: (r: any) => <>{money(r.r.totalMinor, r.r.currency)}<div className="text-xs text-ink/50">{r.r.paymentIntentId ? 'online' : 'pay at hotel'}</div></> },
        { key: 'v', label: 'Requests / VIP', render: (r: any) => <div className="max-w-xs text-xs">{r.r.specialRequests}{r.r.vipPrivileges && <div className="text-hide">★ {r.r.vipPrivileges}</div>}</div> },
        { key: 's', label: 'Status', render: (r: any) => <Badge status={r.r.status} /> },
        { key: 'a', label: '', render: (r: any) => <div className="flex gap-1">{(NEXT[r.r.status] ?? []).map(([s, l]) => <Button key={s} variant={s === 'cancelled' ? 'secondary' : 'primary'} className="px-2 py-1 text-xs" busy={busy} onClick={() => run(async () => { await patch(`/businesses/${id}/reservations/${r.r.id}`, { status: s }); reload(); })}>{l}</Button>)}</div> },
      ]} /></div></Card>
    </>
  );
}
