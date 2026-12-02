'use client';
import { useState } from 'react';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Table } from '@/components/ui';
import { patch } from '@/lib/api';
import { date, money } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function Subscriptions() {
  const { data, reload } = useApi('/admin/subscriptions');
  const { busy, run } = useAction();
  const [edit, setEdit] = useState<any>(null);
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader title="Subscription management" />
      <div className="grid gap-4 md:grid-cols-3">
        {data.plans.map((p: any) => (
          <Card key={p.id} title={p.name} action={<Badge status={p.active ? 'active' : 'inactive'} />}>
            <div className="space-y-1 text-sm">{['USD', 'SOS', 'KES'].map((c) => <div key={c} className="flex justify-between"><span>{c}</span><b>{money(p.prices[c] ?? 0, c)}</b></div>)}</div>
            <div className="mt-2 text-sm text-ink/60">{p.maxProducts ?? 'Unlimited'} products · {p.maxStaff} staff</div>
            <Button variant="secondary" className="mt-3 w-full" onClick={() => setEdit({ ...p, USD: p.prices.USD / 100, SOS: p.prices.SOS / 100, KES: p.prices.KES / 100 })}>Edit</Button>
          </Card>
        ))}
      </div>
      <Card title="Business subscriptions" className="mt-6" pad={false}><div className="p-2"><Table rows={data.subscriptions} columns={[{ key: 'b', label: 'Business', render: (s: any) => s.business }, { key: 'p', label: 'Plan', render: (s: any) => s.plan }, { key: 'pr', label: 'Price', render: (s: any) => money(s.s.priceMinor, s.s.currency) }, { key: 'per', label: 'Period', render: (s: any) => s.s.periodStart ? `${date(s.s.periodStart)} – ${date(s.s.periodEnd)}` : '—' }, { key: 'st', label: 'Status', render: (s: any) => <Badge status={s.s.status} /> }]} /></div></Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={`Edit ${edit?.name}`}>
        {edit && <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">{['USD', 'SOS', 'KES'].map((c) => <Field key={c} label={`${c} / month`}><Input value={edit[c]} onChange={(e) => setEdit({ ...edit, [c]: e.target.value })} /></Field>)}</div>
          <div className="grid grid-cols-2 gap-2"><Field label="Max products (empty = unlimited)"><Input value={edit.maxProducts ?? ''} onChange={(e) => setEdit({ ...edit, maxProducts: e.target.value })} /></Field><Field label="Max staff"><Input value={edit.maxStaff} onChange={(e) => setEdit({ ...edit, maxStaff: e.target.value })} /></Field></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Available to businesses</label>
          <Button className="w-full" busy={busy} onClick={() => run(async () => { await patch(`/admin/subscription-plans/${edit.id}`, { prices: { USD: Math.round(Number(edit.USD) * 100), SOS: Math.round(Number(edit.SOS) * 100), KES: Math.round(Number(edit.KES) * 100) }, maxProducts: edit.maxProducts === '' || edit.maxProducts === null ? null : Number(edit.maxProducts), maxStaff: Number(edit.maxStaff), active: edit.active }); setEdit(null); reload(); }, 'Plan updated')}>Save</Button>
        </div>}
      </Modal>
    </>
  );
}
