'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Card, PageHeader, Select, Table } from '@/components/ui';
import { dateTime, humanize } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function SupportAdmin() {
  const [status, setStatus] = useState('');
  const { data } = useApi(`/admin/support${status ? `?status=${status}` : ''}`);
  return (
    <>
      <PageHeader title="Customer support" subtitle="Sorted by priority (VIP tickets are raised automatically)." action={<Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Open tickets" options={['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'].map((s) => ({ value: s, label: humanize(s) }))} />} />
      <Card pad={false}><div className="p-2"><Table rows={data} onRow={(r: any) => (window.location.href = `/admin/support/${r.t.id}`)} columns={[
        { key: 'n', label: 'Ticket', render: (r: any) => <><Link href={`/admin/support/${r.t.id}`} className="font-medium hover:text-hide">{r.t.subject}</Link><div className="text-xs text-ink/50">{r.t.ticketNumber} · {humanize(r.t.category)}</div></> },
        { key: 'u', label: 'From', render: (r: any) => r.requester }, { key: 'p', label: 'Priority', render: (r: any) => <Badge status={['high', 'urgent'].includes(r.t.priority) ? 'overdue' : 'draft'}>{humanize(r.t.priority)}</Badge> },
        { key: 's', label: 'Status', render: (r: any) => <Badge status={r.t.status} /> }, { key: 'd', label: 'Updated', render: (r: any) => dateTime(r.t.updatedAt) },
      ]} /></div></Card>
    </>
  );
}
