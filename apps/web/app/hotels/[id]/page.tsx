'use client';
import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SmartShell } from '@/components/smart-shell';
import { Button, Card, ErrorBox, Field, Input, Loading, Modal, Notice, Textarea } from '@/components/ui';
import { fileUrl, post } from '@/lib/api';
import { addDays, money, pct, today } from '@/lib/format';
import { useAction, useApi, useAuth } from '@/lib/hooks';

export default function HotelPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useAuth();
  const router = useRouter();
  const { busy, run } = useAction();
  const [checkIn, setIn] = useState(addDays(today(), 1));
  const [checkOut, setOut] = useState(addDays(today(), 3));
  const [guests, setGuests] = useState(2);
  const { data, error } = useApi(`/hotels/${id}/rooms?checkIn=${checkIn}&checkOut=${checkOut}&guests=${guests}`);
  const [room, setRoom] = useState<any>(null);
  const [guestName, setGuestName] = useState(me?.fullName ?? '');
  const [phone, setPhone] = useState(me?.phone ?? '');
  const [requests, setRequests] = useState('');
  const [payNow, setPayNow] = useState(true);

  if (error) return <SmartShell><ErrorBox error={error} /></SmartShell>;
  if (!data) return <SmartShell><Loading /></SmartShell>;
  const h = data.hotel;
  const reserve = () => run(async () => {
    const r = await post('/reservations', { roomTypeId: room.id, checkIn, checkOut, guests, guestName, guestPhone: phone, specialRequests: requests, payNow });
    router.push(r.paymentReference ? `/member/pay/${r.paymentReference}` : `/member/reservations/${r.reservation.id}`);
  });

  return (
    <SmartShell>
      <div className="rounded-3xl bg-ink p-6 text-chalk" style={{ background: 'linear-gradient(135deg,#1F1A16,#5a3018)' }}>
        <h1 className="font-display text-3xl font-bold">{h.name}</h1>
        <p className="mt-1 text-chalk/75">{h.address} · Check-in {h.checkInTime ?? '—'} · Check-out {h.checkOutTime ?? '—'}</p>
        <div className="mt-3 flex flex-wrap gap-2">{h.facilities.map((f: string) => <span key={f} className="rounded-full bg-white/10 px-3 py-1 text-xs">{f}</span>)}</div>
      </div>
      {h.vipPrivileges && <div className="mt-4"><Notice>★ VIP privileges: {h.vipPrivileges}</Notice></div>}
      <div className="card mt-5 grid gap-3 p-4 sm:grid-cols-4">
        <Field label="Check-in"><Input type="date" min={today()} value={checkIn} onChange={(e) => { setIn(e.target.value); if (e.target.value >= checkOut) setOut(addDays(e.target.value, 1)); }} /></Field>
        <Field label="Check-out"><Input type="date" min={addDays(checkIn, 1)} value={checkOut} onChange={(e) => setOut(e.target.value)} /></Field>
        <Field label="Guests"><Input type="number" min={1} max={10} value={guests} onChange={(e) => setGuests(Number(e.target.value))} /></Field>
        <div className="flex items-end text-sm text-ink/60">{data.nights} night{data.nights === 1 ? '' : 's'}</div>
      </div>
      <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.roomTypes.map((t: any) => {
          const nightly = t.pricing.memberPriceMinor ?? t.priceMinor;
          return (
            <div key={t.id} className="card overflow-hidden">
              <div className="flex h-40 items-center justify-center bg-chalk-200 dark:bg-white/5">{t.imageFileIds[0] ? <img src={fileUrl(t.imageFileIds[0])!} alt="" className="h-full w-full object-cover" /> : <span className="text-5xl">🛏</span>}</div>
              <div className="p-4">
                <div className="flex justify-between"><h3 className="font-display text-lg font-bold">{t.name}</h3><span className="text-sm text-ink/60">up to {t.capacity}</span></div>
                <p className="mt-1 text-sm text-ink/70 dark:text-chalk/70">{t.description}</p>
                <div className="mt-2 flex flex-wrap gap-1">{t.facilities.map((f: string) => <span key={f} className="rounded bg-chalk-200 px-2 py-0.5 text-xs dark:bg-white/10">{f}</span>)}</div>
                <div className="mt-3 flex items-end justify-between">
                  <div><div className="font-display text-xl font-bold">{money(nightly, t.currency)}<span className="text-sm font-normal text-ink/60"> / night</span></div>
                    {t.pricing.memberPriceMinor != null && t.pricing.memberPriceMinor < t.priceMinor ? <div className="text-xs text-ink/45 line-through">{money(t.priceMinor, t.currency)}</div> : <div className="text-xs text-success">Members −{pct(t.pricing.standardBps)}</div>}
                  </div>
                  <span className={`text-sm font-semibold ${t.availableRooms ? 'text-success' : 'text-danger'}`}>{t.availableRooms ? `${t.availableRooms} left` : 'Sold out'}</span>
                </div>
                <Button className="mt-3 w-full" disabled={!t.availableRooms || !t.fitsGuests} onClick={() => (me ? setRoom(t) : router.push(`/login?next=/hotels/${id}`))}>{!t.fitsGuests ? 'Too many guests' : 'Reserve'}</Button>
              </div>
            </div>
          );
        })}
      </div>
      {h.houseRules && <Card title="House rules" className="mt-6"><p className="whitespace-pre-line text-sm">{h.houseRules}</p></Card>}
      <Modal open={!!room} onClose={() => setRoom(null)} title={`Reserve: ${room?.name}`}>
        {room && (
          <div className="space-y-4">
            <div className="rounded-xl bg-chalk p-3 text-sm dark:bg-white/5">{checkIn} → {checkOut} · {data.nights} night(s) · {guests} guest(s)<br />Estimated total: <b>{money((room.pricing.memberPriceMinor ?? room.priceMinor) * data.nights, room.currency)}</b> (final price confirmed by GAMBER)</div>
            <Field label="Guest name"><Input value={guestName} onChange={(e) => setGuestName(e.target.value)} /></Field>
            <Field label="Guest phone"><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
            <Field label="Special requests"><Textarea value={requests} onChange={(e) => setRequests(e.target.value)} /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="radio" checked={payNow} onChange={() => setPayNow(true)} className="accent-[#6B3A1E]" /> Pay now (instant confirmation)</label>
            <label className="flex items-center gap-2 text-sm"><input type="radio" checked={!payNow} onChange={() => setPayNow(false)} className="accent-[#6B3A1E]" /> Pay at the hotel (hotel confirms)</label>
            <Button className="w-full" busy={busy} disabled={!guestName} onClick={reserve}>{payNow ? 'Continue to payment' : 'Request reservation'}</Button>
          </div>
        )}
      </Modal>
    </SmartShell>
  );
}
