'use client';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Badge, Card, Input, Loading, PageHeader, Select, Table } from '@/components/ui';
import { dateTime, humanize } from '@/lib/format';
import { useApi } from '@/lib/hooks';

function Businesses() {
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [kind, setKind] = useState('');
  const [search, setSearch] = useState('');
  const { data } = useApi(`/admin/businesses?pageSize=100${status ? `&status=${status}` : ''}${kind ? `&kind=${kind}` : ''}${search ? `&search=${encodeURIComponent(search)}` : ''}`);
  return (
    <>
      <PageHeader title="Business verification & management" />
      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-3">
        <Input placeholder="Search name or merchant code" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={['pending', 'under_review', 'info_required', 'approved', 'rejected', 'suspended'].map((s) => ({ value: s, label: humanize(s) }))} />
        <Select value={kind} onChange={(e) => setKind(e.target.value)} placeholder="All types" options={['retail', 'food', 'hospital', 'hotel', 'service'].map((s) => ({ value: s, label: humanize(s) }))} />
      </div>
      <Card pad={false}><div className="p-2"><Table rows={data?.items} onRow={(r: any) => (window.location.href = `/admin/businesses/${r.id}`)} columns={[
        { key: 'n', label: 'Business', render: (r: any) => <><Link href={`/admin/businesses/${r.id}`} className="font-medium hover:text-hide">{r.name}</Link><div className="font-mono text-xs text-ink/50">{r.code}</div></> },
        { key: 'c', label: 'Category', render: (r: any) => r.category }, { key: 'city', label: 'City', render: (r: any) => r.city }, { key: 'o', label: 'Owner', render: (r: any) => r.owner },
        { key: 's', label: 'Status', render: (r: any) => <Badge status={r.status} /> }, { key: 'd', label: 'Registered', render: (r: any) => dateTime(r.createdAt) },
      ]} /></div></Card>
    </>
  );
}
export default function Page() { return <Suspense fallback={<Loading />}><Businesses /></Suspense>; }
