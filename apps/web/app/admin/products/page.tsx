'use client';
import { useState } from 'react';
import { Badge, Card, Input, PageHeader, Table } from '@/components/ui';
import { patch } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function ProductsAdmin() {
  const [search, setSearch] = useState('');
  const { data, reload } = useApi(`/admin/products${search ? `?search=${encodeURIComponent(search)}` : ''}`);
  const { run } = useAction();
  const moderate = (id: string, status: string) => { const reason = prompt('Reason for this moderation action'); if (reason) run(async () => { await patch(`/admin/products/${id}`, { status, reason }); reload(); }, 'Product updated'); };
  return (
    <>
      <PageHeader title="Product management" subtitle="Review and moderate products across all businesses." action={<Input className="!w-72" placeholder="Search product or business" value={search} onChange={(e) => setSearch(e.target.value)} />} />
      <Card pad={false}><div className="p-2"><Table rows={data} columns={[
        { key: 'name', label: 'Product' }, { key: 'business', label: 'Business' }, { key: 'category', label: 'Category' },
        { key: 'p', label: 'Price', render: (p: any) => money(p.price_minor, p.currency) }, { key: 'stock', label: 'Stock' },
        { key: 's', label: 'Status', render: (p: any) => <Badge status={p.status} /> }, { key: 'd', label: 'Added', render: (p: any) => dateTime(p.created_at) },
        { key: 'a', label: '', render: (p: any) => p.status === 'active' ? <button className="text-sm text-danger" onClick={() => moderate(p.id, 'draft')}>Hide</button> : <button className="link text-sm" onClick={() => moderate(p.id, 'active')}>Restore</button> },
      ]} /></div></Card>
    </>
  );
}
