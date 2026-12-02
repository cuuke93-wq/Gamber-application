'use client';
import { useState } from 'react';
import { Badge, Button, Card, Loading, PageHeader, Select, Table, Tabs } from '@/components/ui';
import { patch, post } from '@/lib/api';
import { date, humanize, money } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function AdsAdmin() {
  const [status, setStatus] = useState('pending_approval');
  const [tab, setTab] = useState<'campaigns' | 'packages'>('campaigns');
  const { data, reload } = useApi(`/admin/advertising${status ? `?status=${status}` : ''}`);
  const { busy, run } = useAction();
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader title="Advertising & promotions" action={tab === 'campaigns' && <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={['pending_payment', 'pending_approval', 'approved', 'rejected', 'ended'].map((s) => ({ value: s, label: humanize(s) }))} />} />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'campaigns', label: 'Campaigns' }, { value: 'packages', label: 'Packages & prices' }]} />
      {tab === 'campaigns' ? <Card pad={false}><div className="p-2"><Table rows={data.campaigns} empty="Nothing here" columns={[
        { key: 't', label: 'Advertisement', render: (r: any) => <><div className="font-medium">{r.c.title}</div><div className="max-w-sm text-xs text-ink/60">{r.c.body}</div></> },
        { key: 'b', label: 'Business', render: (r: any) => r.business }, { key: 'p', label: 'Placement', render: (r: any) => `${r.pkg}` },
        { key: 'd', label: 'Runs', render: (r: any) => `${date(r.c.startsAt)} – ${date(r.c.endsAt)}` }, { key: 'pr', label: 'Paid', render: (r: any) => money(r.c.priceMinor, r.c.currency) },
        { key: 's', label: 'Status', render: (r: any) => <Badge status={r.c.status} /> },
        { key: 'a', label: '', render: (r: any) => r.c.status === 'pending_approval' ? <div className="flex gap-1"><Button className="px-2 py-1 text-xs" busy={busy} onClick={() => run(async () => { await post(`/admin/advertising/${r.c.id}/decision`, { decision: 'approve' }); reload(); }, 'Published')}>Approve</Button><Button variant="danger" className="px-2 py-1 text-xs" onClick={() => { const note = prompt('Reason for rejection (the business is refunded)'); if (note) run(async () => { await post(`/admin/advertising/${r.c.id}/decision`, { decision: 'reject', note }); reload(); }, 'Rejected and refunded'); }}>Reject</Button></div> : null },
      ]} /></div></Card> : <Card pad={false}><div className="p-2"><Table rows={data.packages} columns={[
        { key: 'name', label: 'Package' }, { key: 'pl', label: 'Placement', render: (p: any) => humanize(p.placement) }, { key: 'durationDays', label: 'Days' },
        { key: 'pr', label: 'Prices', render: (p: any) => Object.entries(p.prices).map(([c, v]) => money(v as number, c)).join(' · ') },
        { key: 'a', label: 'Active', render: (p: any) => <button onClick={() => run(async () => { await patch(`/admin/ad-packages/${p.id}`, { active: !p.active }); reload(); })}><Badge status={p.active ? 'active' : 'inactive'} /></button> },
        { key: 'e', label: '', render: (p: any) => <button className="link text-sm" onClick={() => { const v = prompt('USD price', String(p.prices.USD / 100)); if (v) run(async () => { await patch(`/admin/ad-packages/${p.id}`, { prices: { ...p.prices, USD: Math.round(Number(v) * 100) } }); reload(); }); }}>Edit USD</button> },
      ]} /></div></Card>}
    </>
  );
}
