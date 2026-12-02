'use client';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Badge, Button, Card, Input, Loading, PageHeader, Select, Table } from '@/components/ui';
import { dateTime, humanize } from '@/lib/format';
import { useApi } from '@/lib/hooks';

function Members() {
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [level, setLevel] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const { data } = useApi(`/admin/members?page=${page}&pageSize=25${status ? `&status=${status}` : ''}${level ? `&level=${level}` : ''}${search ? `&search=${encodeURIComponent(search)}` : ''}`);
  return (
    <>
      <PageHeader title="Member verification & management" />
      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-3">
        <Input placeholder="Search name, email, phone, member ID" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} placeholder="All statuses" options={['draft', 'pending_review', 'info_required', 'approved', 'rejected', 'suspended'].map((s) => ({ value: s, label: humanize(s) }))} />
        <Select value={level} onChange={(e) => setLevel(e.target.value)} placeholder="All levels" options={[{ value: 'standard', label: 'Standard' }, { value: 'vip', label: 'VIP' }]} />
      </div>
      <Card pad={false}><div className="p-2"><Table rows={data?.items} onRow={(r: any) => (window.location.href = `/admin/members/${r.userId}`)} columns={[
        { key: 'n', label: 'Member', render: (r: any) => <><Link href={`/admin/members/${r.userId}`} className="font-medium hover:text-hide">{r.fullName}</Link><div className="text-xs text-ink/50">{r.email} · {r.phone}</div></> },
        { key: 'id', label: 'Member ID', render: (r: any) => <span className="font-mono text-xs">{r.memberNumber ?? '—'}</span> },
        { key: 'c', label: 'City', render: (r: any) => r.city ?? '—' },
        { key: 'l', label: 'Level', render: (r: any) => r.level ? <Badge status={r.level} /> : '—' },
        { key: 's', label: 'Application', render: (r: any) => <Badge status={r.status} /> },
        { key: 'd', label: 'Submitted', render: (r: any) => dateTime(r.submittedAt) },
      ]} /></div></Card>
      {data && data.pages > 1 && <div className="mt-4 flex justify-center gap-3"><Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><span className="py-2 text-sm">{page}/{data.pages}</span><Button variant="secondary" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</Button></div>}
    </>
  );
}
export default function Page() { return <Suspense fallback={<Loading />}><Members /></Suspense>; }
