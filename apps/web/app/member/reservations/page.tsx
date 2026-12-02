'use client';
import Link from 'next/link';
import { Badge, Empty, Loading, PageHeader } from '@/components/ui';
import { date, money } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Reservations() {
  const { data } = useApi('/reservations');
  return (
    <>
      <PageHeader title="Hotel reservations" action={<Link href="/hotels" className="btn-primary">Find a hotel</Link>} />
      {!data ? <Loading /> : !data.length ? <Empty title="No reservations yet" action={<Link href="/hotels" className="btn-primary">Browse hotels</Link>} /> : (
        <div className="space-y-3">
          {data.map((r: any) => (
            <Link key={r.r.id} href={`/member/reservations/${r.r.id}`} className="card flex flex-wrap items-center gap-4 p-4 hover:ring-acacia">
              <span className="text-3xl">🛏</span>
              <div className="min-w-0 flex-1"><div className="font-semibold">{r.hotel}</div><div className="text-sm text-ink/60">{r.roomType} · {date(r.r.checkIn)} → {date(r.r.checkOut)} · {r.r.nights} night(s) · {r.r.bookingRef}</div></div>
              <div className="text-right font-display font-bold">{money(r.r.totalMinor, r.r.currency)}</div>
              <Badge status={r.r.status} />
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
