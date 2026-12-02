'use client';
import { useCallback, useEffect, useState } from 'react';
import { useBusiness } from '@/components/role-shells';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select } from '@/components/ui';
import { post } from '@/lib/api';
import { today } from '@/lib/format';
import { useAction, useApi, usePoll } from '@/lib/hooks';

const ACTIONS: Record<string, { label: string; action: string; variant?: 'secondary' | 'danger' }[]> = {
  waiting: [{ label: 'Arrived', action: 'arrive' }, { label: 'No show', action: 'no_show', variant: 'secondary' }],
  arrived: [{ label: 'Call', action: 'call' }, { label: 'Start', action: 'start', variant: 'secondary' }],
  called: [{ label: 'Start', action: 'start' }, { label: 'Recall', action: 'recall', variant: 'secondary' }, { label: 'No show', action: 'no_show', variant: 'secondary' }],
  in_consultation: [{ label: 'Complete', action: 'complete' }],
  no_show: [{ label: 'Recall', action: 'recall', variant: 'secondary' }],
};

export default function Reception() {
  const { id } = useBusiness();
  const [date, setDate] = useState(today());
  const { data, reload } = useApi(`/businesses/${id}/queue?date=${date}`);
  const doctors = useApi(`/businesses/${id}/doctors`);
  const { busy, run } = useAction();
  const [walkIn, setWalkIn] = useState(false);
  const [w, setW] = useState({ doctorId: '', name: '' });
  const [checkin, setCheckin] = useState('');
  const poll = useCallback(() => { reload(); }, [reload]);
  usePoll(poll, 5000, true);

  // Live updates via Server-Sent Events (falls back to polling above).
  useEffect(() => {
    const es = new EventSource(`/api/businesses/${id}/queue/stream`);
    es.onmessage = () => reload();
    return () => es.close();
  }, [id, reload]);

  if (!data || !doctors.data) return <Loading />;
  const act = (tid: string, action: string) => run(async () => { await post(`/businesses/${id}/queue/tickets/${tid}/action`, { action }); reload(); });

  return (
    <>
      <PageHeader title="Reception & queue" subtitle="Separate queue per doctor. Updates live." action={<>
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="!w-auto" />
        <Button onClick={() => { setW({ doctorId: doctors.data[0]?.id ?? '', name: '' }); setWalkIn(true); }}>+ Walk-in patient</Button>
        <a className="btn-secondary" href={`/display/${data.displayToken}`} target="_blank" rel="noreferrer">Open TV display</a>
      </>} />
      <Card className="mb-5">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Check in by booking reference or ticket QR" className="flex-1"><Input placeholder="HSP-000123 or GAMBER:H:…" value={checkin} onChange={(e) => setCheckin(e.target.value)} /></Field>
          <Button busy={busy} disabled={!checkin} onClick={() => run(async () => { await post(`/businesses/${id}/queue/check-in`, checkin.startsWith('GAMBER:') ? { payload: checkin } : { bookingRef: checkin }); setCheckin(''); reload(); }, 'Patient checked in')}>Check in</Button>
        </div>
      </Card>
      <div className="grid gap-5 xl:grid-cols-2">
        {data.summary.map((d: any) => {
          const tickets = data.tickets.filter((t: any) => t.doctorId === d.doctorId);
          return (
            <Card key={d.doctorId} title={<span>{d.doctor} <span className="text-sm font-normal text-ink/55">· {d.department}</span></span>} action={<Button className="px-3 py-1.5 text-sm" busy={busy} disabled={date !== today()} onClick={() => run(async () => { await post(`/businesses/${id}/queue/doctors/${d.doctorId}/call-next`); reload(); })}>Call next</Button>}>
              <div className="mb-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-hide p-2 text-chalk"><div className="text-[11px] uppercase">Current</div><div className="font-display text-2xl font-bold">{d.current ?? '—'}</div></div>
                <div className="rounded-xl bg-chalk-200 p-2 dark:bg-white/10"><div className="text-[11px] uppercase">Next</div><div className="font-display text-2xl font-bold">{d.next ?? '—'}</div></div>
                <div className="rounded-xl bg-chalk-200 p-2 dark:bg-white/10"><div className="text-[11px] uppercase">Waiting / done</div><div className="font-display text-2xl font-bold">{d.waiting} / {d.completed}</div></div>
              </div>
              <div className="max-h-96 divide-y divide-chalk-200 overflow-y-auto dark:divide-white/10">
                {tickets.map((t: any) => (
                  <div key={t.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="w-14 font-display text-lg font-bold">{t.code}</span>
                    <div className="min-w-0 flex-1 text-sm"><div className="font-medium">{t.patient}{t.vip && <span className="ml-1 rounded bg-acacia/25 px-1 text-[10px] font-bold text-hide">VIP</span>}</div><div className="text-xs text-ink/50">{t.walkIn ? 'Walk-in' : `${t.slotTime} · ${t.bookingRef}`}{t.memberNumber ? ` · ${t.memberNumber}` : ''}</div></div>
                    <Badge status={t.status} />
                    <div className="flex gap-1">{(ACTIONS[t.status] ?? []).map((a) => <Button key={a.action} variant={a.variant ?? 'primary'} className="px-2 py-1 text-xs" disabled={busy} onClick={() => act(t.id, a.action)}>{a.label}</Button>)}
                      {['waiting', 'arrived', 'called'].includes(t.status) && t.appointmentId && <Button variant="secondary" className="px-2 py-1 text-xs" onClick={() => confirm('Cancel this appointment?') && run(async () => { await post(`/appointments/${t.appointmentId}/cancel`); reload(); })}>Cancel</Button>}
                    </div>
                  </div>
                ))}
                {!tickets.length && <div className="py-4 text-center text-sm text-ink/50">No patients</div>}
              </div>
            </Card>
          );
        })}
      </div>
      <Modal open={walkIn} onClose={() => setWalkIn(false)} title="Register walk-in patient">
        <div className="space-y-4">
          <Field label="Doctor"><Select value={w.doctorId} onChange={(e) => setW({ ...w, doctorId: e.target.value })} options={doctors.data.map((d: any) => ({ value: d.id, label: `${d.fullName} (${d.queuePrefix})` }))} /></Field>
          <Field label="Patient name"><Input value={w.name} onChange={(e) => setW({ ...w, name: e.target.value })} /></Field>
          <Button className="w-full" busy={busy} disabled={!w.name} onClick={() => run(async () => { const t = await post(`/businesses/${id}/queue/walk-in`, w); setWalkIn(false); reload(); return t; }, 'Queue ticket issued')}>Issue queue number</Button>
        </div>
      </Modal>
    </>
  );
}
