'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, Empty, Field, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { api, del, patch } from '@/lib/api';
import { money } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function CartPage() {
  const { data, setData } = useApi('/cart');
  const router = useRouter();
  const { busy, run } = useAction();
  const [checkout, setCheckout] = useState<Record<string, { fulfillment: string; address: string; note: string }>>({});
  if (!data) return <Loading />;
  const opts = (id: string) => checkout[id] ?? { fulfillment: 'pickup', address: '', note: '' };
  const setOpt = (id: string, k: string, v: string) => setCheckout({ ...checkout, [id]: { ...opts(id), [k]: v } });

  return (
    <>
      <PageHeader title="Shopping cart" subtitle="Items are grouped by business. Each business is paid separately." />
      {!data.groups.length ? <Empty title="Your cart is empty" action={<Link href="/market" className="btn-primary">Browse marketplace</Link>} /> : (
        <div className="space-y-6">
          {data.groups.map((g: any) => (
            <Card key={g.business.id} title={<Link href={`/market/b/${g.business.slug}`}>{g.business.name}</Link>}>
              <div className="divide-y divide-chalk-200 dark:divide-white/10">
                {g.items.map((it: any) => (
                  <div key={it.productId} className="flex flex-wrap items-center gap-3 py-3">
                    <div className="min-w-0 flex-1"><div className="font-medium">{it.name}</div><div className="text-sm text-ink/60">{money(it.unitPriceMinor, g.currency)} each{!it.available && <span className="ml-2 text-danger">only {it.stock} in stock</span>}</div></div>
                    <div className="flex items-center gap-1">
                      <button className="btn-secondary h-8 w-8 p-0" onClick={() => run(async () => setData(await patch(`/cart/${it.productId}`, { quantity: it.quantity - 1 })))}>−</button>
                      <span className="w-8 text-center font-semibold">{it.quantity}</span>
                      <button className="btn-secondary h-8 w-8 p-0" onClick={() => run(async () => setData(await patch(`/cart/${it.productId}`, { quantity: it.quantity + 1 })))}>+</button>
                    </div>
                    <div className="w-28 text-right"><div className="font-semibold">{money(it.lineFinalMinor, g.currency)}</div>{it.lineDiscountMinor > 0 && <div className="text-xs text-ink/45 line-through">{money(it.lineOriginalMinor, g.currency)}</div>}</div>
                    <button className="text-sm text-danger" onClick={() => run(async () => setData(await del(`/cart/${it.productId}`)))}>Remove</button>
                  </div>
                ))}
              </div>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="space-y-3">
                  <Field label="Fulfilment"><Select value={opts(g.business.id).fulfillment} onChange={(e) => setOpt(g.business.id, 'fulfillment', e.target.value)} options={[{ value: 'pickup', label: 'Pick up in store' }, { value: 'delivery', label: 'Delivery' }]} /></Field>
                  {opts(g.business.id).fulfillment === 'delivery' && <Field label="Delivery address"><Textarea rows={2} value={opts(g.business.id).address} onChange={(e) => setOpt(g.business.id, 'address', e.target.value)} /></Field>}
                  <Field label="Note to business"><Textarea rows={2} value={opts(g.business.id).note} onChange={(e) => setOpt(g.business.id, 'note', e.target.value)} /></Field>
                </div>
                <div className="rounded-2xl bg-chalk p-4 dark:bg-white/5">
                  <div className="flex justify-between"><span>Subtotal</span><span>{money(g.originalMinor, g.currency)}</span></div>
                  <div className="flex justify-between text-success"><span>{g.level ? `${g.level.toUpperCase()} discount` : 'Discount'}</span><span>−{money(g.discountMinor, g.currency)}</span></div>
                  <div className="mt-2 flex justify-between border-t border-chalk-200 pt-2 font-display text-xl font-bold dark:border-white/10"><span>Total</span><span>{money(g.finalMinor, g.currency)}</span></div>
                  <Button className="mt-4 w-full" busy={busy} disabled={!g.business.open || g.items.some((x: any) => !x.available)} onClick={() => run(async () => {
                    const o = opts(g.business.id);
                    const r = await api('/orders/checkout', { method: 'POST', body: { businessId: g.business.id, fulfillment: o.fulfillment, deliveryAddress: o.address || undefined, note: o.note || undefined } });
                    router.push(`/member/pay/${r.paymentReference}`);
                  })}>Checkout &amp; pay</Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
