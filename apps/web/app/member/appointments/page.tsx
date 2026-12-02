'use client';
import Link from 'next/link';
import { Badge, Empty, Loading, PageHeader } from '@/components/ui';
import { date } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Appointments() {
  const { data } = useApi('/appointments');
  return (
    <>
      <PageHeader title="Hospital appointments" action={<Link href="/hospitals" className="btn-primary">Book appointment</Link>} />
      {!data ? <Loading /> : !data.length ? <Empty title="No appointments" action={<Link href="/hospitals" className="btn-primary">Find a doctor</Link>} /> : (
        <div className="space-y-3">
          {data.map((r: any) => (
            <Link key={r.a.id} href={`/member/appointments/${r.a.id}`} className="card flex flex-wrap items-center gap-4 p-4 hover:ring-acacia">
              <div className="flex h-14 w-14 flex-col items-center justify-center rounded-xl bg-hide text-chalk"><span className="font-display text-lg font-bold leading-none">{r.queueCode ?? '—'}</span><span className="text-[10px]">queue</span></div>
              <div className="min-w-0 flex-1"><div className="font-semibold">{r.doctor} <span className="font-normal text-ink/60">· {r.specialty}</span></div><div className="text-sm text-ink/60">{r.hospital} · {date(r.a.appointmentDate)} at {r.a.slotTime} · {r.a.bookingRef}</div></div>
              <Badge status={r.a.status} />
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
