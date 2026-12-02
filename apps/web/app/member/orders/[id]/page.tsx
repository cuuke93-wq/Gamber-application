'use client';
import Link from 'next/link';
import { use } from 'react';
import { Badge, Button, Card, ErrorBox, KV, Loading, PageHeader, Table } from '@/components/ui';
import { post } from '@/lib/api';
import { dateTime, humanize, money } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: o, error, reload } = useApi(`/orders/${id}`);
  const { busy, run } = useAction();
  if (error) return <ErrorBox error={error} />;
  if (!o) return <Loading />;
  const steps = ['pending_payment', 'paid', 'processing', 'ready', 'completed'];
  const at = steps.indexOf(o.status);
  return (
    <>
      <PageHeader title={`Order ${o.orderNumber}`} subtitle={o.business} back="/member/orders" action={<Badge status={o.status} />} />
      {at >= 0 && <div className="mb-6 grid grid-cols-5 gap-1 text-center text-xs font-semibold">{steps.map((s, i) => <div key={s} className={`rounded-lg py-2 ${i <= at ? 'bg-hide text-chalk' : 'bg-chalk-200 text-ink/50 dark:bg-white/10'}`}>{humanize(s)}</div>)}</div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card title="Items"><Table rows={o.items} columns={[
          { key: 'name', label: 'Product' }, { key: 'quantity', label: 'Qty' },
          { key: 'u', label: 'Unit', render: (r: any) => money(r.unitPriceMinor, o.currency) },
          { key: 'd', label: 'Discount', render: (r: any) => <span className="text-success">−{money(r.discountMinor, o.currency)}</span> },
          { key: 't', label: 'Total', render: (r: any) => <b>{money(r.lineTotalMinor, o.currency)}</b> },
        ]} /></Card>
        <Card title="Summary">
          <KV items={[['Subtotal', money(o.subtotalMinor, o.currency)], ['Discount', money(o.discountMinor, o.currency)], ['Total', <b key="t">{money(o.totalMinor, o.currency)}</b>], ['Fulfilment', humanize(o.fulfillment)], ['Placed', dateTime(o.createdAt)], ['Payment', o.paymentReference]]} />
          <div className="mt-5 space-y-2">
            {o.status === 'pending_payment' && <Link href={`/member/pay/${o.paymentReference}`} className="btn-primary w-full">Pay now</Link>}
            {['pending_payment', 'paid'].includes(o.status) && <Button variant="secondary" className="w-full" busy={busy} onClick={() => confirm('Cancel this order?') && run(async () => { await post(`/orders/${id}/cancel`); reload(); }, o.status === 'paid' ? 'Order cancelled and refunded' : 'Order cancelled')}>Cancel order</Button>}
          </div>
        </Card>
      </div>
    </>
  );
}
