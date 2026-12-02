'use client';
import Link from 'next/link';
import { use } from 'react';
import { LogoMark } from '@/components/brand';
import { Badge, Button, ErrorBox, Loading, Notice } from '@/components/ui';
import { post } from '@/lib/api';
import { date, money } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

/** Digital hotel booking confirmation. */
export default function Reservation({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: x, error, reload } = useApi(`/reservations/${id}`);
  const { busy, run } = useAction();
  if (error) return <ErrorBox error={error} />;
  if (!x) return <Loading />;
  const r = x.r;
  return (
    <div className="mx-auto max-w-md">
      <div className="overflow-hidden rounded-3xl bg-white text-ink shadow-xl ring-1 ring-black/5">
        <div className="flex items-center justify-between px-6 py-4 text-chalk" style={{ background: 'linear-gradient(135deg,#1F1A16,#5a3018)' }}><div className="flex items-center gap-2"><LogoMark size={32} variant="reversed" /><span className="wordmark">GAMBER</span></div><span className="text-xs uppercase tracking-widest text-acacia">Booking confirmation</span></div>
        <div className="px-6 py-5">
          <div className="text-center"><div className="font-display text-2xl font-bold">{x.hotel}</div><div className="text-sm text-ink/55">{x.hotelAddress}</div><div className="mt-2"><Badge status={r.status} /></div></div>
          <div className="my-4 border-t border-dashed border-ink/20" />
          {[['Booking reference', <span key="b" className="font-mono">{r.bookingRef}</span>], ['Guest', r.guestName], ['Room', `${x.roomType} · Room ${x.room}`], ['Check-in', `${date(r.checkIn)} from ${x.checkInTime ?? '—'}`], ['Check-out', `${date(r.checkOut)} by ${x.checkOutTime ?? '—'}`], ['Nights / guests', `${r.nights} / ${r.guests}`], ['Room price', money(r.priceMinor, r.currency)], ['Member discount', `−${money(r.discountMinor, r.currency)}`], ['Total', <b key="t">{money(r.totalMinor, r.currency)}</b>], ['Payment', x.paymentStatus ? (x.paymentStatus === 'succeeded' ? 'Paid' : x.paymentStatus.replace('_', ' ')) : 'Pay at hotel']].map(([k, v]) => (
            <div key={k as string} className="flex justify-between gap-4 py-1 text-sm"><span className="text-ink/55">{k}</span><span className="text-right">{v}</span></div>
          ))}
          {r.vipPrivileges && <div className="mt-3 rounded-xl bg-acacia/15 p-3 text-sm">★ VIP privileges: {r.vipPrivileges}</div>}
          {r.specialRequests && <div className="mt-3 text-sm"><b>Requests:</b> {r.specialRequests}</div>}
        </div>
      </div>
      <div className="no-print mt-4 space-y-2">
        {r.status === 'pending' && x.reference && x.paymentStatus === 'awaiting_member' && <Link href={`/member/pay/${x.reference}`} className="btn-primary w-full">Complete payment</Link>}
        {r.status === 'pending' && !x.reference && <Notice>Awaiting confirmation from the hotel.</Notice>}
        <div className="flex gap-2">
          <button className="btn-secondary flex-1" onClick={() => window.print()}>Save / print</button>
          {['pending', 'confirmed'].includes(r.status) && <Button variant="danger" className="flex-1" busy={busy} onClick={() => confirm('Cancel this reservation? Paid bookings are refunded.') && run(async () => { await post(`/reservations/${id}/cancel`); reload(); }, 'Reservation cancelled')}>Cancel</Button>}
        </div>
      </div>
    </div>
  );
}
