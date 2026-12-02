'use client';
import { useState } from 'react';
import { Badge, Button, Card, Field, Input, Loading, Modal, Notice, PageHeader, Select, Table } from '@/components/ui';
import { patch, post } from '@/lib/api';
import { humanize, pct } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function Commissions() {
  const rules = useApi('/admin/commissions');
  const geo = useApi('/geo');
  const businesses = useApi('/admin/businesses?pageSize=100&status=approved');
  const { busy, run } = useAction();
  const [f, setF] = useState<any>(null);
  if (!rules.data || !geo.data) return <Loading />;
  const n = (list: any[], id: string | null) => list?.find((x: any) => x.id === id)?.name;
  return (
    <>
      <PageHeader title="Commission rules" action={<Button onClick={() => setF({ name: '', ratePercent: '3', countryId: '', cityId: '', categoryId: '', businessId: '', transactionKind: '' })}>New rule</Button>} />
      <Notice>Commission is charged on the amount the customer actually paid (after the member discount). Refunds reverse commission proportionally; payment-provider fees are deducted from the business, not from platform revenue. The most specific active rule applies.</Notice>
      <Card pad={false} className="mt-4"><div className="p-2"><Table rows={rules.data} columns={[
        { key: 'name', label: 'Rule' }, { key: 'r', label: 'Rate', render: (r: any) => <b>{pct(r.rateBps)}</b> },
        { key: 's', label: 'Scope', render: (r: any) => [n(geo.data.countries, r.countryId), n(geo.data.cities, r.cityId), n(geo.data.categories, r.categoryId), n(businesses.data?.items ?? [], r.businessId), r.transactionKind && humanize(r.transactionKind)].filter(Boolean).join(' · ') || 'Global default' },
        { key: 'a', label: 'Active', render: (r: any) => <button onClick={() => run(async () => { await patch(`/admin/commissions/${r.id}`, { active: !r.active }); rules.reload(); })}><Badge status={r.active ? 'active' : 'inactive'} /></button> },
        { key: 'e', label: '', render: (r: any) => <button className="link text-sm" onClick={() => { const v = prompt('New rate %', String(r.rateBps / 100)); if (v) run(async () => { await patch(`/admin/commissions/${r.id}`, { ratePercent: v }); rules.reload(); }, 'Updated'); }}>Change rate</button> },
      ]} /></div></Card>
      <Modal open={!!f} onClose={() => setF(null)} title="New commission rule">
        {f && <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Rate %"><Input value={f.ratePercent} onChange={(e) => setF({ ...f, ratePercent: e.target.value })} /></Field>
          <Field label="Country"><Select value={f.countryId} onChange={(e) => setF({ ...f, countryId: e.target.value })} placeholder="All" options={geo.data.countries.map((c: any) => ({ value: c.id, label: c.name }))} /></Field>
          <Field label="City"><Select value={f.cityId} onChange={(e) => setF({ ...f, cityId: e.target.value })} placeholder="All" options={geo.data.cities.map((c: any) => ({ value: c.id, label: c.name }))} /></Field>
          <Field label="Category"><Select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })} placeholder="All" options={geo.data.categories.map((c: any) => ({ value: c.id, label: c.name }))} /></Field>
          <Field label="Transaction type"><Select value={f.transactionKind} onChange={(e) => setF({ ...f, transactionKind: e.target.value })} placeholder="All" options={['order', 'qr', 'hotel', 'appointment', 'service'].map((k) => ({ value: k, label: humanize(k) }))} /></Field>
          <Field label="Business" className="sm:col-span-2"><Select value={f.businessId} onChange={(e) => setF({ ...f, businessId: e.target.value })} placeholder="All" options={(businesses.data?.items ?? []).map((b: any) => ({ value: b.id, label: b.name }))} /></Field>
          <Button className="sm:col-span-2" busy={busy} disabled={!f.name} onClick={() => run(async () => { await post('/admin/commissions', { name: f.name, ratePercent: f.ratePercent, countryId: f.countryId || null, cityId: f.cityId || null, categoryId: f.categoryId || null, businessId: f.businessId || null, transactionKind: f.transactionKind || null }); setF(null); rules.reload(); }, 'Rule created')}>Create</Button>
        </div>}
      </Modal>
    </>
  );
}
