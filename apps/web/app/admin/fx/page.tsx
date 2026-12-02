'use client';
import { useState } from 'react';
import { Badge, Button, Card, Field, Input, Loading, Notice, PageHeader, Select, Table } from '@/components/ui';
import { patch, post } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function Fx() {
  const { data, reload } = useApi('/admin/fx');
  const { busy, run } = useAction();
  const [f, setF] = useState({ currency: 'KES', unitsPerUsd: '' });
  if (!data) return <Loading />;
  const latest = (c: string) => data.rates.find((r: any) => r.currency === c);
  return (
    <>
      <PageHeader title="Currencies & exchange rates" />
      <Notice>Rates are append-only. Every transaction stores the exact rate used at payment time, so changing a rate never alters historical transactions. Provider: {data.provider}{data.provider === 'manual' ? ' — enter rates from your bank or central bank publication.' : ''}</Notice>
      <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_360px]">
        <Card title="Currencies"><Table rows={data.currencies} columns={[
          { key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'symbol', label: 'Symbol' },
          { key: 'r', label: 'Current rate', render: (c: any) => c.code === 'USD' ? 'Reporting currency' : latest(c.code) ? `1 USD = ${(1 / Number(latest(c.code).usdPerUnit)).toFixed(2)} ${c.code}` : <span className="text-danger">not set</span> },
          { key: 'a', label: 'Active', render: (c: any) => <button disabled={c.code === 'USD'} onClick={() => run(async () => { await patch(`/admin/currencies/${c.code}`, { active: !c.active }); reload(); })}><Badge status={c.active ? 'active' : 'inactive'} /></button> },
        ]} /></Card>
        <Card title="Publish new rate"><div className="space-y-3">
          <Field label="Currency"><Select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} options={[{ value: 'KES', label: 'KES' }, { value: 'SOS', label: 'SOS' }]} /></Field>
          <Field label={`1 USD = ? ${f.currency}`}><Input inputMode="decimal" value={f.unitsPerUsd} onChange={(e) => setF({ ...f, unitsPerUsd: e.target.value })} /></Field>
          <Button className="w-full" busy={busy} disabled={!(Number(f.unitsPerUsd) > 0)} onClick={() => run(async () => { await post('/admin/fx', { currency: f.currency, unitsPerUsd: Number(f.unitsPerUsd) }); setF({ ...f, unitsPerUsd: '' }); reload(); }, 'Rate published')}>Publish</Button>
        </div></Card>
      </div>
      <Card title="Rate history" className="mt-6"><Table rows={data.rates} columns={[{ key: 'currency', label: 'Currency' }, { key: 'r', label: 'Rate', render: (r: any) => `1 USD = ${(1 / Number(r.usdPerUnit)).toFixed(4)}` }, { key: 'source', label: 'Source' }, { key: 'd', label: 'Effective', render: (r: any) => dateTime(r.effectiveAt) }]} /></Card>
    </>
  );
}
