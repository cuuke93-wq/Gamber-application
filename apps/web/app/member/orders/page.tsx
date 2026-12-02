'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Card, Empty, Loading, PageHeader, Tabs } from '@/components/ui';
import { dateTime, money } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Orders() {
  const orders = useApi('/orders');
  const bookings = useApi('/bookings');
  const [tab, setTab] = useState<'orders' | 'bookings'>('orders');
  return (
    <>
      <PageHeader title="Orders & bookings" />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'orders', label: 'Orders', count: orders.data?.length }, { value: 'bookings', label: 'Service bookings', count: bookings.data?.length }]} />
      {tab === 'orders' && (!orders.data ? <Loading /> : !orders.data.length ? <Empty title="No orders yet" action={<Link href="/market" className="btn-primary">Shop now</Link>} /> : (
        <div className="space-y-3">
          {orders.data.map((o: any) => (
            <Link key={o.id} href={`/member/orders/${o.id}`} className="card flex flex-wrap items-center gap-4 p-4 hover:ring-acacia">
              <div className="min-w-0 flex-1"><div className="font-semibold">{o.business}</div><div className="text-sm text-ink/60">{o.orderNumber} · {dateTime(o.createdAt)} · {o.items.length} item(s)</div></div>
              <div className="text-right"><div className="font-display font-bold">{money(o.totalMinor, o.currency)}</div>{o.discountMinor > 0 && <div className="text-xs text-success">saved {money(o.discountMinor, o.currency)}</div>}</div>
              <Badge status={o.status} />
            </Link>
          ))}
        </div>
      ))}
      {tab === 'bookings' && (
        <Card pad={false}><div className="p-2">
          {(bookings.data ?? []).map((b: any) => <div key={b.b.id} className="flex items-center justify-between border-b border-chalk-200 p-3 last:border-0 dark:border-white/10"><div><div className="font-medium">{b.service}</div><div className="text-sm text-ink/60">{b.business} · {dateTime(b.b.scheduledAt)} · {b.b.bookingRef}</div></div><Badge status={b.b.status} /></div>)}
          {!bookings.data?.length && <div className="p-6 text-center text-sm text-ink/50">No service bookings</div>}
        </div></Card>
      )}
    </>
  );
}
