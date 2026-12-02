'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, PageHeader, Select, Table } from '@/components/ui';
import { dateTime, humanize, money } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Transactions() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const { data } = useApi(`/payments?page=${page}&pageSize=20${status ? `&status=${status}` : ''}`);
  return (
    <>
      <PageHeader title="Transaction history" action={<Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} placeholder="All statuses" options={['succeeded', 'pending_provider', 'awaiting_member', 'refunded', 'partially_refunded', 'failed', 'expired', 'cancelled'].map((s) => ({ value: s, label: humanize(s) }))} />} />
      <Card pad={false}><div className="p-2">
        <Table rows={data?.items} columns={[
          { key: 'd', label: 'Date', render: (r: any) => dateTime(r.createdAt) },
          { key: 'b', label: 'Business', render: (r: any) => <><div className="font-medium">{r.business ?? 'GAMBER'}</div><div className="text-xs text-ink/50">{humanize(r.kind)} · {r.reference}</div></> },
          { key: 'o', label: 'Original', render: (r: any) => money(r.originalMinor, r.currency) },
          { key: 's', label: 'Saved', render: (r: any) => <span className="text-success">{money(r.discountMinor, r.currency)}</span> },
          { key: 'f', label: 'Paid', render: (r: any) => <b>{money(r.finalMinor, r.currency)}</b> },
          { key: 'm', label: 'Method', render: (r: any) => humanize(r.method) },
          { key: 'st', label: 'Status', render: (r: any) => <Badge status={r.status} /> },
          { key: 'a', label: '', render: (r: any) => r.receiptNumber ? <Link className="link" href={`/member/receipts/${r.receiptNumber}`}>Receipt</Link> : ['awaiting_member', 'pending_provider', 'awaiting_business'].includes(r.status) ? <Link className="link" href={`/member/pay/${r.reference}`}>Open</Link> : null },
        ]} />
      </div></Card>
      {data && data.pages > 1 && <div className="mt-4 flex justify-center gap-3"><Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><Button variant="secondary" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</Button></div>}
    </>
  );
}
