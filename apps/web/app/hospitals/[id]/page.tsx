'use client';
import { use, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SmartShell } from '@/components/smart-shell';
import { LogoMark } from '@/components/brand';
import { Button, Card, ErrorBox, Field, Input, Loading, Notice, Textarea } from '@/components/ui';
import { api, fileUrl, post } from '@/lib/api';
import { WEEKDAYS, addDays, money, pct, today } from '@/lib/format';
import { useAction, useApi, useAuth } from '@/lib/hooks';

export default function HospitalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: h, error } = useApi(`/hospitals/${id}`);
  const { me } = useAuth();
  const router = useRouter();
  const { busy, run } = useAction();
  const [dept, setDept] = useState('');
  const [doctor, setDoctor] = useState<any>(null);
  const [date, setDate] = useState(addDays(today(), 1));
  const [slots, setSlots] = useState<any[] | null>(null);
  const [slot, setSlot] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!doctor) return;
    setSlots(null); setSlot('');
    api(`/doctors/${doctor.id}/availability?date=${date}`).then((r) => setSlots(r.slots)).catch(() => setSlots([]));
  }, [doctor, date]);

  if (error) return <SmartShell><ErrorBox error={error} /></SmartShell>;
  if (!h) return <SmartShell><Loading /></SmartShell>;
  const doctors = h.doctors.filter((d: any) => !dept || d.departmentId === dept);
  const book = () => {
    if (!me) return router.push(`/login?next=/hospitals/${id}`);
    run(async () => {
      const t = await post('/appointments', { doctorId: doctor.id, date, slotTime: slot, notes });
      router.push(`/member/appointments/${t.id}`);
    }, 'Appointment confirmed');
  };

  return (
    <SmartShell>
      <div className="card flex flex-wrap items-center gap-4 p-5">
        {h.logoFileId ? <img src={fileUrl(h.logoFileId)!} alt="" className="h-16 w-16 rounded-xl object-cover" /> : <LogoMark size={64} />}
        <div className="flex-1"><h1 className="font-display text-2xl font-bold">{h.name}</h1><div className="text-sm text-ink/60 dark:text-chalk/60">{h.address}, {h.city} · {h.phone}</div></div>
      </div>
      {h.vipPrivileges && <div className="mt-4"><Notice>★ VIP privileges: {h.vipPrivileges} <span className="block text-xs opacity-80">VIP privileges never override clinical priority or emergency care.</span></Notice></div>}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
        <div>
          <div className="mb-4 flex flex-wrap gap-2">
            <button onClick={() => setDept('')} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${!dept ? 'bg-hide text-chalk' : 'bg-white ring-1 ring-chalk-200 dark:bg-ink-800'}`}>All departments</button>
            {h.departments.map((d: any) => <button key={d.id} onClick={() => setDept(d.id)} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${dept === d.id ? 'bg-hide text-chalk' : 'bg-white ring-1 ring-chalk-200 dark:bg-ink-800'}`}>{d.name}</button>)}
          </div>
          <div className="space-y-3">
            {doctors.map((d: any) => (
              <button key={d.id} onClick={() => setDoctor(d)} disabled={d.status !== 'available'} className={`card flex w-full items-center gap-4 p-4 text-left transition ${doctor?.id === d.id ? 'ring-2 ring-hide' : 'hover:ring-acacia'} disabled:opacity-50`}>
                {d.photoFileId ? <img src={fileUrl(d.photoFileId)!} alt="" className="h-14 w-14 rounded-full object-cover" /> : <span className="flex h-14 w-14 items-center justify-center rounded-full bg-hide font-display text-xl font-bold text-chalk">{d.fullName.split(' ').slice(-1)[0][0]}</span>}
                <div className="min-w-0 flex-1">
                  <div className="font-display font-bold">{d.fullName}</div>
                  <div className="text-sm text-ink/60 dark:text-chalk/60">{d.specialty} · {d.experienceYears} yrs · {d.qualifications}</div>
                  <div className="mt-1 text-xs text-ink/55">{d.days.map((w: number) => WEEKDAYS[w].slice(0, 3)).join(', ')} {d.sessions[0] ? `· ${d.sessions[0].startTime}–${d.sessions[0].endTime}` : ''}</div>
                </div>
                <div className="text-right">
                  <div className="font-display font-bold">{money(d.fee.memberPriceMinor ?? d.fee.priceMinor, d.currency)}</div>
                  {d.fee.memberPriceMinor != null && d.fee.memberPriceMinor < d.fee.priceMinor && <div className="text-xs text-ink/45 line-through">{money(d.fee.priceMinor, d.currency)}</div>}
                  {d.fee.memberPriceMinor == null && <div className="text-xs text-success">Members −{pct(d.fee.standardBps)}</div>}
                  {d.status !== 'available' && <div className="text-xs text-danger">{d.status.replace('_', ' ')}</div>}
                </div>
              </button>
            ))}
          </div>
        </div>
        <Card title="Book an appointment" className="h-fit lg:sticky lg:top-20">
          {!doctor ? <p className="text-sm text-ink/60">Select a doctor to see available times.</p> : (
            <div className="space-y-4">
              <div className="rounded-xl bg-chalk p-3 text-sm dark:bg-white/5"><b>{doctor.fullName}</b><br />{doctor.specialty}</div>
              <Field label="Date"><Input type="date" min={today()} max={addDays(today(), 60)} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
              <div>
                <div className="mb-1.5 text-sm font-medium">Available times</div>
                {!slots ? <Loading /> : !slots.length ? <p className="text-sm text-ink/60">No consultations on {WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]}.</p> : (
                  <div className="grid grid-cols-4 gap-2">
                    {slots.map((s) => <button key={s.slot} disabled={!s.available} onClick={() => setSlot(s.slot)} className={`rounded-lg py-2 text-sm font-semibold ${slot === s.slot ? 'bg-hide text-chalk' : s.available ? 'bg-chalk-200 hover:bg-acacia/30 dark:bg-white/10' : 'bg-chalk-200/40 text-ink/30 line-through dark:bg-white/5'}`}>{s.slot}</button>)}
                  </div>
                )}
              </div>
              <Field label="Reason for visit (optional)" hint="Do not include sensitive medical details."><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
              <Button className="w-full" busy={busy} disabled={!slot} onClick={book}>Confirm appointment</Button>
              <p className="text-xs text-ink/55">The consultation fee is paid at the hospital (scan its GAMBER QR to apply your discount).</p>
            </div>
          )}
        </Card>
      </div>
    </SmartShell>
  );
}
