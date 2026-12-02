'use client';
import { useState } from 'react';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Table, Tabs, Textarea } from '@/components/ui';
import { del, patch, post } from '@/lib/api';
import { date, humanize, pct, usd } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

const blank = { name: '', description: '', kind: 'membership', membershipLevel: 'standard', percent: '5', countryId: '', cityId: '', categoryId: '', businessId: '', productId: '', minSpendUsd: '0', startsAt: '', endsAt: '', stackable: false, excludedProductIds: '' };

export default function DiscountsAdmin() {
  const rules = useApi('/admin/discounts');
  const report = useApi('/admin/discounts/report');
  const geo = useApi('/geo');
  const businesses = useApi('/admin/businesses?pageSize=100&status=approved');
  const { busy, run } = useAction();
  const [tab, setTab] = useState<'rules' | 'report'>('rules');
  const [edit, setEdit] = useState<any>(null);
  if (!rules.data || !geo.data) return <Loading />;
  const name = (list: any[], id: string | null) => list?.find((x: any) => x.id === id)?.name;
  const scope = (r: any) => [name(geo.data.countries, r.countryId), name(geo.data.cities, r.cityId), name(geo.data.categories, r.categoryId), name(businesses.data?.items ?? [], r.businessId), r.productId ? 'product' : null].filter(Boolean).join(' · ') || 'All';
  const open = (r?: any) => setEdit(r ? { ...blank, ...r, percent: String(r.percentBps / 100), minSpendUsd: String(r.minSpendUsdMinor / 100), startsAt: r.startsAt?.slice(0, 10) ?? '', endsAt: r.endsAt?.slice(0, 10) ?? '', countryId: r.countryId ?? '', cityId: r.cityId ?? '', categoryId: r.categoryId ?? '', businessId: r.businessId ?? '', productId: r.productId ?? '', description: r.description ?? '', excludedProductIds: r.excludedProductIds.join(', ') } : blank);
  const save = () => run(async () => {
    const e = edit;
    const body = { name: e.name, description: e.description || null, kind: e.kind, membershipLevel: e.membershipLevel, percent: e.percent, countryId: e.countryId || null, cityId: e.cityId || null, categoryId: e.categoryId || null, businessId: e.businessId || null, productId: e.productId || null, minSpendUsd: e.minSpendUsd || 0, startsAt: e.startsAt || null, endsAt: e.endsAt || null, stackable: !!e.stackable, excludedProductIds: e.excludedProductIds ? e.excludedProductIds.split(',').map((x: string) => x.trim()).filter(Boolean) : [] };
    if (e.id) await patch(`/admin/discounts/${e.id}`, body); else await post('/admin/discounts', body);
    setEdit(null); rules.reload();
  }, 'Discount rule saved');
  const set = (k: string) => (ev: any) => setEdit({ ...edit, [k]: ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value });

  return (
    <>
      <PageHeader title="Discount management" subtitle="All discounts are calculated on the server. The most specific matching rule wins; discounts never stack unless both rules and the system setting allow it." action={<Button onClick={() => open()}>New rule</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'rules', label: 'Rules', count: rules.data.length }, { value: 'report', label: 'Usage report' }]} />
      {tab === 'rules' && <Card pad={false}><div className="p-2"><Table rows={rules.data} columns={[
        { key: 'n', label: 'Rule', render: (r: any) => <><div className="font-medium">{r.name}</div><div className="text-xs text-ink/50">{humanize(r.kind)}{r.stackable ? ' · stackable' : ''}</div></> },
        { key: 'l', label: 'Level', render: (r: any) => <Badge status={r.membershipLevel === 'any' ? 'draft' : r.membershipLevel}>{humanize(r.membershipLevel)}</Badge> },
        { key: 'p', label: 'Discount', render: (r: any) => <b>{pct(r.percentBps)}</b> },
        { key: 's', label: 'Scope', render: (r: any) => scope(r) },
        { key: 'w', label: 'Validity', render: (r: any) => `${r.startsAt ? date(r.startsAt) : '—'} → ${r.endsAt ? date(r.endsAt) : '∞'}${r.minSpendUsdMinor ? ` · min ${usd(r.minSpendUsdMinor)}` : ''}` },
        { key: 'u', label: 'Usage', render: (r: any) => `${r.uses} · ${usd(r.savingsUsdMinor)}` },
        { key: 'st', label: 'Status', render: (r: any) => <button onClick={() => run(async () => { await patch(`/admin/discounts/${r.id}`, { status: r.status === 'active' ? 'suspended' : 'active' }); rules.reload(); })}><Badge status={r.status} /></button> },
        { key: 'a', label: '', render: (r: any) => <div className="flex gap-2"><button className="link text-sm" onClick={() => open(r)}>Edit</button><button className="text-sm text-danger" onClick={() => confirm('Delete rule? (Rules with usage are suspended instead.)') && run(async () => { await del(`/admin/discounts/${r.id}`); rules.reload(); })}>Delete</button></div> },
      ]} /></div></Card>}
      {tab === 'report' && report.data && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Savings by rule (last 30 days)"><Table rows={report.data.rules} columns={[{ key: 'name', label: 'Rule' }, { key: 'uses', label: 'Uses' }, { key: 's', label: 'Member savings', render: (r: any) => usd(r.savings_usd_minor) }]} /></Card>
          <Card title="By membership level"><Table rows={report.data.byLevel} columns={[{ key: 'l', label: 'Level', render: (r: any) => humanize(r.membership_level ?? 'none') }, { key: 'transactions', label: 'Transactions' }, { key: 's', label: 'Savings', render: (r: any) => usd(r.savings_usd_minor) }]} /></Card>
        </div>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit discount rule' : 'New discount rule'} wide>
        {edit && <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Name" className="sm:col-span-2"><Input value={edit.name} onChange={set('name')} /></Field>
          <Field label="Discount %"><Input value={edit.percent} onChange={set('percent')} /></Field>
          <Field label="Type"><Select value={edit.kind} onChange={set('kind')} options={[{ value: 'membership', label: 'Membership discount' }, { value: 'promotion', label: 'Promotion / campaign' }]} /></Field>
          <Field label="Membership level"><Select value={edit.membershipLevel} onChange={set('membershipLevel')} options={[{ value: 'standard', label: 'Standard' }, { value: 'vip', label: 'VIP only' }, { value: 'any', label: 'Any member' }]} /></Field>
          <Field label="Minimum spend (USD)"><Input value={edit.minSpendUsd} onChange={set('minSpendUsd')} /></Field>
          <Field label="Country"><Select value={edit.countryId} onChange={set('countryId')} placeholder="All" options={geo.data.countries.map((c: any) => ({ value: c.id, label: c.name }))} /></Field>
          <Field label="City"><Select value={edit.cityId} onChange={set('cityId')} placeholder="All" options={geo.data.cities.map((c: any) => ({ value: c.id, label: c.name }))} /></Field>
          <Field label="Category"><Select value={edit.categoryId} onChange={set('categoryId')} placeholder="All" options={geo.data.categories.map((c: any) => ({ value: c.id, label: c.name }))} /></Field>
          <Field label="Business" className="sm:col-span-2"><Select value={edit.businessId} onChange={set('businessId')} placeholder="All businesses" options={(businesses.data?.items ?? []).map((b: any) => ({ value: b.id, label: b.name }))} /></Field>
          <Field label="Product ID (optional)"><Input value={edit.productId} onChange={set('productId')} /></Field>
          <Field label="Starts"><Input type="date" value={edit.startsAt} onChange={set('startsAt')} /></Field>
          <Field label="Expires"><Input type="date" value={edit.endsAt} onChange={set('endsAt')} /></Field>
          <label className="flex items-center gap-2 self-end pb-3 text-sm"><input type="checkbox" checked={edit.stackable} onChange={set('stackable')} /> Stackable</label>
          <Field label="Excluded product IDs (comma separated)" className="sm:col-span-3"><Textarea rows={2} value={edit.excludedProductIds} onChange={set('excludedProductIds')} /></Field>
          <Field label="Description" className="sm:col-span-3"><Input value={edit.description} onChange={set('description')} /></Field>
          <Button className="sm:col-span-3" busy={busy} disabled={!edit.name} onClick={save}>Save rule</Button>
        </div>}
      </Modal>
    </>
  );
}
