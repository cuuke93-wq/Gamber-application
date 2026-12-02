'use client';
import Link from 'next/link';
import { use, useState } from 'react';
import { Badge, Button, Card, ErrorBox, Field, Input, KV, Loading, Modal, PageHeader, Table } from '@/components/ui';
import { post } from '@/lib/api';
import { dateTime, humanize, money, pct } from '@/lib/format';
import { useAction, useApi, useAuth } from '@/lib/hooks';

export default function PaymentDetail({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = use(params);
  const { me } = useAuth();
  const { data, error, reload } = useApi(`/admin/payments/${ref}`);
  const { busy, run } = useAction();
  const [refund, setRefund] = useState(false);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const i = data.intent;
  return (
    <>
      <PageHeader title={i.reference} subtitle={`${humanize(i.kind)} · ${humanize(i.source)}`} back="/admin/payments" action={<><Badge status={i.status} />{me?.permissions.includes('payments.refund') && ['succeeded', 'partially_refunded'].includes(i.status) && <Button variant="danger" onClick={() => setRefund(true)}>Refund</Button>}</>} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Amounts"><KV items={[['Original', money(i.originalMinor, i.currency)], ['Discount', `${money(i.discountMinor, i.currency)} (${pct(i.discountBps)}, ${humanize(i.membershipLevel)})`], ['Paid', money(i.finalMinor, i.currency)], ['USD equivalent', `${money(i.amountUsdMinor, 'USD')} @ ${i.fxRate}`], ['Commission', `${money(i.commissionMinor, i.currency)} (${pct(i.commissionBps)})`], ['Provider fee', money(i.feeMinor, i.currency)], ['Refunded', money(i.refundedMinor, i.currency)], ['Receipt', i.receiptNumber ? <Link key="r" className="link" href={`/receipts/${i.receiptNumber}`}>{i.receiptNumber}</Link> : '—']]} /></Card>
        <Card title="Lifecycle"><KV items={[['Business', i.business?.name ?? 'Platform'], ['Provider', i.provider ?? '—'], ['Provider ref', i.providerRef ?? '—'], ['Created', dateTime(i.createdAt)], ['Expires', dateTime(i.expiresAt)], ['Paid', dateTime(i.paidAt)], ['Settlement', i.settlementId ?? 'not settled'], ['Failure', i.failureReason ?? '—']]} /></Card>
        <Card title="Attempts"><Table rows={data.attempts} columns={[{ key: 'provider', label: 'Provider' }, { key: 's', label: 'Status', render: (a: any) => <Badge status={a.status} /> }, { key: 'providerRef', label: 'Ref' }, { key: 'd', label: 'At', render: (a: any) => dateTime(a.createdAt) }]} /></Card>
        <Card title="Provider callbacks"><Table rows={data.callbacks} empty="None" columns={[{ key: 'providerEventId', label: 'Event' }, { key: 'v', label: 'Signature', render: (c: any) => (c.signatureValid ? '✓ valid' : '✗ invalid') }, { key: 'result', label: 'Result' }, { key: 'd', label: 'At', render: (c: any) => dateTime(c.receivedAt) }]} /></Card>
        <Card title="Ledger entries" className="lg:col-span-2"><Table rows={data.ledger} columns={[{ key: 'account', label: 'Account' }, { key: 'd', label: 'Debit', render: (l: any) => (l.debitMinor ? money(l.debitMinor, l.currency) : '') }, { key: 'c', label: 'Credit', render: (l: any) => (l.creditMinor ? money(l.creditMinor, l.currency) : '') }, { key: 't', label: 'At', render: (l: any) => dateTime(l.createdAt) }]} /></Card>
        <Card title="Refunds"><Table rows={data.refunds} empty="None" columns={[{ key: 'a', label: 'Amount', render: (r: any) => money(r.amountMinor, i.currency) }, { key: 'reason', label: 'Reason' }, { key: 's', label: 'Status', render: (r: any) => <Badge status={r.status} /> }]} /></Card>
      </div>
      <Modal open={refund} onClose={() => setRefund(false)} title="Refund payment">
        <div className="space-y-4"><Field label="Amount (empty = full remaining)"><Input value={amount} onChange={(e) => setAmount(e.target.value)} /></Field><Field label="Reason"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button variant="danger" className="w-full" busy={busy} disabled={reason.length < 3} onClick={() => run(async () => { await post(`/payments/${ref}/refunds`, { reason, amount: amount || undefined }); setRefund(false); reload(); }, 'Refund processed')}>Process refund</Button></div>
      </Modal>
    </>
  );
}
