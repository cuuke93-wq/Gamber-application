'use client';
import { use, useEffect, useState } from 'react';
import { LogoMark } from '@/components/brand';
import { api } from '@/lib/api';

/** Public TV display for hospital receptions. Shows queue numbers only – no patient information. */
export default function QueueDisplay({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [data, setData] = useState<any>(null);
  const [now, setNow] = useState(new Date());
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    let prev: Record<string, string | null> = {};
    const apply = (d: any) => {
      for (const r of d.rows) if (prev[r.doctorId] !== undefined && prev[r.doctorId] !== r.current && r.current) setFlash(r.doctorId);
      prev = Object.fromEntries(d.rows.map((r: any) => [r.doctorId, r.current]));
      setData(d);
    };
    api(`/public/queue/${token}`).then(apply).catch(() => setData({ error: true }));
    const es = new EventSource(`/api/public/queue/${token}/stream`);
    es.onmessage = (e) => apply(JSON.parse(e.data));
    const poll = setInterval(() => api(`/public/queue/${token}`).then(apply).catch(() => {}), 20_000); // fallback
    const clock = setInterval(() => setNow(new Date()), 1000);
    return () => { es.close(); clearInterval(poll); clearInterval(clock); };
  }, [token]);
  useEffect(() => { if (flash) { const t = setTimeout(() => setFlash(null), 6000); return () => clearTimeout(t); } }, [flash]);

  if (!data) return <div className="flex min-h-screen items-center justify-center bg-ink text-chalk">Loading…</div>;
  if (data.error) return <div className="flex min-h-screen items-center justify-center bg-ink text-chalk">Display link is not valid.</div>;
  return (
    <div className="min-h-screen bg-ink p-8 text-chalk" style={{ background: 'linear-gradient(160deg,#1F1A16,#3a2416)' }}>
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-4"><LogoMark size={64} variant="reversed" /><div><div className="font-display text-4xl font-bold uppercase tracking-wide">{data.hospital}</div><div className="text-acacia">Patient queue · {now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</div></div></div>
        <div className="font-display text-5xl font-bold tabular-nums">{now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</div>
      </header>
      <table className="mt-10 w-full text-left">
        <thead><tr className="text-xl uppercase tracking-widest text-acacia"><th className="pb-4">Doctor</th><th className="pb-4 text-center">Current</th><th className="pb-4 text-center">Next</th><th className="pb-4 text-center">Waiting</th></tr></thead>
        <tbody>
          {data.rows.map((r: any) => (
            <tr key={r.doctorId} className={`border-t border-white/10 transition ${flash === r.doctorId ? 'bg-acacia/30' : ''}`}>
              <td className="py-5"><div className="font-display text-3xl font-bold">{r.doctor}</div><div className="text-lg text-chalk/60">{r.department}{r.status !== 'available' ? ' · not available today' : ''}</div></td>
              <td className="py-5 text-center"><span className={`inline-block min-w-40 rounded-2xl px-6 py-3 font-display text-6xl font-bold ${r.current ? 'bg-acacia text-ink' : 'text-chalk/30'}`}>{r.current ?? '—'}</span></td>
              <td className="py-5 text-center font-display text-5xl font-bold text-chalk/85">{r.next ?? '—'}</td>
              <td className="py-5 text-center font-display text-4xl text-chalk/70">{r.waiting}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <footer className="fixed inset-x-0 bottom-0 bg-hide px-8 py-3 text-center text-lg">Please have your GAMBER appointment ticket ready · Emergency patients are always seen first</footer>
    </div>
  );
}
