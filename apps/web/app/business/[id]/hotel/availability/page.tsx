'use client';
import { useState } from 'react';
import { useBusiness } from '@/components/role-shells';
import { Card, Input, Loading, PageHeader } from '@/components/ui';
import { today } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Availability() {
  const { id } = useBusiness();
  const [from, setFrom] = useState(today());
  const { data } = useApi(`/businesses/${id}/hotel/availability?from=${from}&days=21`);
  if (!data) return <Loading />;
  const types = [...new Map(data.cells.map((c: any) => [c.room_type_id, c.name])).entries()] as [string, string][];
  const nights = [...new Set(data.cells.map((c: any) => String(c.night).slice(0, 10)))] as string[];
  return (
    <>
      <PageHeader title="Room availability" subtitle="Booked / available rooms per night" action={<Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="!w-auto" />} />
      <Card pad={false}>
        <div className="overflow-x-auto p-3">
          <table className="text-center text-xs">
            <thead><tr><th className="sticky left-0 bg-white px-3 py-2 text-left dark:bg-ink-800">Room type</th>{nights.map((n) => <th key={n} className="px-1.5 py-2 font-semibold">{new Date(`${n}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</th>)}</tr></thead>
            <tbody>
              {types.map(([tid, name]) => (
                <tr key={tid}>
                  <td className="sticky left-0 bg-white px-3 py-2 text-left font-semibold dark:bg-ink-800">{name}</td>
                  {nights.map((n) => {
                    const c = data.cells.find((x: any) => x.room_type_id === tid && String(x.night).startsWith(n));
                    const free = c.total - c.booked;
                    return <td key={n} className="p-0.5"><div className={`rounded-md px-1.5 py-2 font-bold ${free <= 0 ? 'bg-danger/80 text-white' : free <= 1 ? 'bg-acacia/60 text-ink' : 'bg-success/15 text-success'}`}>{c.booked}/{c.total}</div></td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
