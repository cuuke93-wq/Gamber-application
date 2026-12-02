'use client';
import { useState } from 'react';
import { Badge, Button, Card, Field, Input, Loading, PageHeader, Select, Table } from '@/components/ui';
import { patch, post } from '@/lib/api';
import { humanize } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function Categories() {
  const { data, reload } = useApi('/geo');
  const { busy, run } = useAction();
  const [f, setF] = useState({ name: '', slug: '', kind: 'retail', icon: '' });
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader title="Business categories" />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card pad={false}><div className="p-2"><Table rows={data.categories} columns={[{ key: 'name', label: 'Category' }, { key: 'slug', label: 'Slug' }, { key: 'k', label: 'Type', render: (c: any) => humanize(c.kind) }, { key: 'sort', label: 'Order' }, { key: 'a', label: 'Active', render: (c: any) => <button onClick={() => run(async () => { await patch(`/admin/categories/${c.id}`, { active: !c.active }); reload(); })}><Badge status={c.active ? 'active' : 'inactive'} /></button> }]} /></div></Card>
        <Card title="Add category"><div className="space-y-3">
          <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, slug: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-') })} /></Field>
          <Field label="Slug"><Input value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /></Field>
          <Field label="Type"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} options={['retail', 'food', 'hospital', 'hotel', 'service'].map((k) => ({ value: k, label: humanize(k) }))} /></Field>
          <Button className="w-full" busy={busy} disabled={!f.name} onClick={() => run(async () => { await post('/admin/categories', { ...f, icon: f.icon || undefined }); setF({ name: '', slug: '', kind: 'retail', icon: '' }); reload(); }, 'Category added')}>Add</Button>
          <p className="text-xs text-ink/55">Remember to add Standard and VIP discount rules for new categories.</p>
        </div></Card>
      </div>
    </>
  );
}
