'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useBusiness } from '@/components/role-shells';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Table } from '@/components/ui';
import { post } from '@/lib/api';
import { dateTime, humanize, money } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function Transactions() {
  const { id, can } = useBusiness();
  const [page, setPage] = useState(1);
  const [source, setSource] = useState('');
  const [status, setStatus] = useState('');
  const { data, reload } = useApi(`/businesses/${id}/transactions?page=${page}&pageSize=25${source ? `&source=${source}` : ''}${status ? `&status=${status}` : ''}`);
  const { busy, run } = useAction();
  const [refund, setRefund] = useState<any>(null);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  return (
    <>
      <PageHeader title="Transactions" subtitle="QR payments and online orders. Only member numbers are shown — personal data is protected." action={<>
        <Select value={source} onChange={(e) => setSource(e.target.value)} placeholder="All sources" options={[{ value: 'qr_dynamic', label: 'QR – cashier request' }, { value: 'qr_static', label: 'QR – static code' }, { value: 'online', label: 'Online' }]} />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={['succeeded', 'refunded', 'partially_refunded', 'failed', 'expired', 'cancelled'].map((s) => ({ value: s, label: humanize(s) }))} />
      </>} />
      <Card pad={false}><div className="p-2"><Table rows={data?.items} columns={[
        { key: 'd', label: 'Date', render: (r: any) => dateTime(r.paidAt ?? r.createdAt) },
        { key: 'r', label: 'Reference', render: (r: any) => <><div className="font-mono text-xs">{r.reference}</div><div className="text-xs text-ink/50">{humanize(r.source)} · {humanize(r.kind)}</div></> },
        { key: 'm', label: 'Member', render: (r: any) => r.memberNumber ?? '—' },
        { key: 'o', label: 'Original', render: (r: any) => money(r.originalMinor, r.currency) },
        { key: 'disc', label: 'Discount', render: (r: any) => <span className="text-success">−{money(r.discountMinor, r.currency)}</span> },
        { key: 'f', label: 'Paid', render: (r: any) => <b>{money(r.finalMinor, r.currency)}</b> },
        { key: 'c', label: 'Commission', render: (r: any) => money(r.commissionMinor, r.currency) },
        { key: 's', label: 'Status', render: (r: any) => <Badge status={r.status} /> },
        { key: 'a', label: '', render: (r: any) => <div className="flex gap-2">{r.receiptNumber && <Link className="link text-xs" href={`/receipts/${r.receiptNumber}`}>Receipt</Link>}{can('orders.manage') && ['succeeded', 'partially_refunded'].includes(r.status) && <button className="text-xs text-danger" onClick={() => { setRefund(r); setAmount(''); setReason(''); }}>Refund</button>}</div> },
      ]} /></div></Card>
      {data && data.pages > 1 && <div className="mt-4 flex justify-center gap-3"><Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><Button variant="secondary" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</Button></div>}
      <Modal open={!!refund} onClose={() => setRefund(null)} title={`Request refund – ${refund?.reference}`}>
        <div className="space-y-4">
          <p className="text-sm">Refunds are reviewed by GAMBER finance and returned to the customer&apos;s original payment method. The commission is reversed proportionally.</p>
          <Field label={`Amount (max ${refund ? money(refund.finalMinor - refund.refundedMinor, refund.currency) : ''}) – leave empty for full`}><Input value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Reason"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button className="w-full" busy={busy} disabled={reason.length < 3} onClick={() => run(async () => { await post(`/payments/${refund.reference}/refunds`, { reason, amount: amount || undefined }); setRefund(null); reload(); }, 'Refund requested')}>Request refund</Button>
        </div>
      </Modal>
    </>
  );
}
