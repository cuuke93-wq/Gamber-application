'use client';
import { useState } from 'react';
import { useBusiness } from '@/components/role-shells';
import { Badge, Button, Card, Empty, Loading, PageHeader, Select } from '@/components/ui';
import { patch } from '@/lib/api';
import { dateTime, humanize, money } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

const NEXT: Record<string, string[]> = { paid: ['processing', 'ready', 'completed'], processing: ['ready', 'completed'], ready: ['completed'] };

export default function Orders() {
  const { id } = useBusiness();
  const [status, setStatus] = useState('');
  const { data, reload } = useApi(`/businesses/${id}/orders${status ? `?status=${status}` : ''}`);
  const { busy, run } = useAction();
  return (
    <>
      <PageHeader title="Orders" action={<Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All orders" options={['paid', 'processing', 'ready', 'completed', 'cancelled', 'refunded'].map((s) => ({ value: s, label: humanize(s) }))} />} />
      {!data ? <Loading /> : !data.length ? <Empty title="No orders" /> : (
        <div className="space-y-4">
          {data.map((o: any) => (
            <Card key={o.id} title={<span>{o.orderNumber} <span className="text-sm font-normal text-ink/60">· {o.memberNumber} · {dateTime(o.createdAt)}</span></span>} action={<Badge status={o.status} />}>
              <div className="grid gap-4 md:grid-cols-[1fr_260px]">
                <div className="text-sm">
                  {o.items.map((i: any) => <div key={i.id} className="flex justify-between border-b border-chalk-200 py-1.5 dark:border-white/10"><span>{i.quantity} × {i.name}</span><span>{money(i.lineTotalMinor, o.currency)}</span></div>)}
                  <div className="mt-2 text-ink/60">{humanize(o.fulfillment)}{o.deliveryAddress ? ` → ${o.deliveryAddress}` : ''}{o.note ? ` · “${o.note}”` : ''}</div>
                </div>
                <div className="rounded-xl bg-chalk p-3 text-sm dark:bg-white/5">
                  <div className="flex justify-between"><span>Subtotal</span><span>{money(o.subtotalMinor, o.currency)}</span></div>
                  <div className="flex justify-between text-success"><span>Member discount</span><span>−{money(o.discountMinor, o.currency)}</span></div>
                  <div className="flex justify-between font-bold"><span>Paid</span><span>{money(o.totalMinor, o.currency)}</span></div>
                  <div className="mt-3 flex flex-wrap gap-1">{(NEXT[o.status] ?? []).map((s) => <Button key={s} className="px-2.5 py-1 text-xs" busy={busy} onClick={() => run(async () => { await patch(`/businesses/${id}/orders/${o.id}`, { status: s }); reload(); })}>Mark {humanize(s)}</Button>)}</div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
