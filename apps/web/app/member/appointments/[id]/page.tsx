'use client';
import { use, useCallback, useState } from 'react';
import { LogoMark } from '@/components/brand';
import { Badge, Button, ErrorBox, Field, Input, Loading, Modal, Notice, QrSvg } from '@/components/ui';
import { api, post } from '@/lib/api';
import { date, money, today } from '@/lib/format';
import { useAction, useApi, usePoll } from '@/lib/hooks';

/** Digital hospital appointment ticket with live queue position. */
export default function Ticket({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: t, error, reload } = useApi(`/appointments/${id}`);
  const { busy, run } = useAction();
  const [resched, setResched] = useState(false);
  const poll = useCallback(() => { reload(); }, [reload]);
  usePoll(poll, 15_000, !!t && t.date === today() && ['confirmed', 'arrived'].includes(t.status));
  if (error) return <ErrorBox error={error} />;
  if (!t) return <Loading />;

  return (
    <div className="mx-auto max-w-md">
      <div className="overflow-hidden rounded-3xl bg-white text-ink shadow-xl ring-1 ring-black/5">
        <div className="flex items-center justify-between bg-hide px-6 py-4 text-chalk"><div className="flex items-center gap-2"><LogoMark size={32} variant="reversed" /><span className="wordmark">GAMBER</span></div><span className="text-xs uppercase tracking-widest text-acacia">Hospital appointment</span></div>
        <div className="px-6 py-5">
          <div className="text-center">
            <div className="text-xs uppercase tracking-widest text-ink/50">Queue number</div>
            <div className="font-display text-6xl font-bold text-hide">{t.queueNumber ?? '—'}</div>
            <div className="mt-1"><Badge status={t.status} /></div>
            {t.date === today() && t.nowServing && <div className="mt-2 text-sm">Now serving <b>{t.nowServing}</b> · {t.waitingAhead ?? 0} waiting</div>}
          </div>
          <div className="my-4 border-t border-dashed border-ink/20" />
          {[['Hospital', t.hospital], ['Doctor', t.doctor], ['Specialty', t.specialty], ['Department', t.department], ['Date', date(t.date)], ['Time', t.time], ['Patient', t.member], ['Member ID', t.memberNumber], ['Booking reference', <span key="r" className="font-mono">{t.bookingRef}</span>], ['Consultation fee', `${money(t.feeMinor - t.discountMinor, t.currency)}${t.discountMinor ? ` (after ${money(t.discountMinor, t.currency)} member discount)` : ''}`]].map(([k, v]) => (
            <div key={k as string} className="flex justify-between gap-4 py-1 text-sm"><span className="text-ink/55">{k}</span><span className="text-right font-medium">{v}</span></div>
          ))}
          {t.vipPrivileges && <div className="mt-3 rounded-xl bg-acacia/15 p-3 text-sm">★ {t.vipPrivileges}</div>}
          <div className="mt-5 flex justify-center"><QrSvg svg={t.qr.svg} size={190} /></div>
          <p className="mt-2 text-center text-xs text-ink/50">Show this code at reception to check in. Pay the fee at the hospital with GAMBER QR.</p>
        </div>
      </div>
      <div className="no-print mt-4 flex gap-2">
        <button className="btn-secondary flex-1" onClick={() => window.print()}>Save / print</button>
        {t.status === 'confirmed' && <Button variant="secondary" className="flex-1" onClick={() => setResched(true)}>Reschedule</Button>}
        {t.status === 'confirmed' && <Button variant="danger" className="flex-1" busy={busy} onClick={() => confirm('Cancel this appointment?') && run(async () => { await post(`/appointments/${id}/cancel`); reload(); }, 'Appointment cancelled')}>Cancel</Button>}
      </div>
      <Modal open={resched} onClose={() => setResched(false)} title="Reschedule">
        <RescheduleForm id={id} doctorId={t.doctorId} onDone={() => { setResched(false); reload(); }} />
      </Modal>
      {t.status === 'no_show' && <div className="mt-4"><Notice tone="warning">You were marked as a no-show. Please book a new appointment.</Notice></div>}
    </div>
  );
}

function RescheduleForm({ id, doctorId, onDone }: { id: string; doctorId: string; onDone: () => void }) {
  const { busy, run } = useAction();
  const [d, setD] = useState('');
  const [slots, setSlots] = useState<any[] | null>(null);
  const [time, setTime] = useState('');
  const pick = async (v: string) => { setD(v); setTime(''); setSlots(null); setSlots((await api(`/doctors/${doctorId}/availability?date=${v}`)).slots); };
  return (
    <div className="space-y-4">
      <Field label="New date"><Input type="date" min={today()} value={d} onChange={(e) => pick(e.target.value)} /></Field>
      {d && (!slots ? <Loading /> : !slots.length ? <p className="text-sm text-ink/60">No consultations that day.</p> : (
        <div className="grid grid-cols-4 gap-2">{slots.map((s) => <button key={s.slot} disabled={!s.available} onClick={() => setTime(s.slot)} className={`rounded-lg py-2 text-sm font-semibold ${time === s.slot ? 'bg-hide text-chalk' : s.available ? 'bg-chalk-200 dark:bg-white/10' : 'text-ink/30 line-through'}`}>{s.slot}</button>)}</div>
      ))}
      <Button className="w-full" busy={busy} disabled={!d || !time} onClick={() => run(async () => { await post(`/appointments/${id}/reschedule`, { date: d, slotTime: time }); onDone(); }, 'Rescheduled — new queue number issued')}>Confirm new time</Button>
    </div>
  );
}
