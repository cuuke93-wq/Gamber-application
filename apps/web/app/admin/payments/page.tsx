'use client';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Badge, Button, Card, Input, Loading, Notice, PageHeader, Select, Table, Tabs } from '@/components/ui';
import { patch, post } from '@/lib/api';
import { dateTime, humanize, money, today } from '@/lib/format';
import { useAction, useApi, useAuth } from '@/lib/hooks';

type Tab = 'all' | 'qr' | 'refunds' | 'reconciliation' | 'suspicious' | 'providers';

function Payments() {
  const params = useSearchParams();
  const { me } = useAuth();
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) ?? (params.get('suspicious') ? 'suspicious' : 'all'));
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [day, setDay] = useState(today());
  const [page, setPage] = useState(1);
  const list = useApi(['all', 'qr'].includes(tab) ? `/admin/payments?page=${page}&pageSize=30${status ? `&status=${status}` : ''}${search ? `&search=${encodeURIComponent(search)}` : ''}${tab === 'qr' ? '&kind=qr' : ''}` : null);
  const refunds = useApi(tab === 'refunds' ? '/admin/refunds' : null);
  const recon = useApi(tab === 'reconciliation' ? `/admin/reconciliation?date=${day}` : null);
  const sus = useApi(tab === 'suspicious' ? '/admin/payments-suspicious' : null);
  const providers = useApi(tab === 'providers' ? '/admin/payment-providers' : null);
  const { busy, run } = useAction();
  return (
    <>
      <PageHeader title="Payments & QR transactions" />
      <Tabs value={tab} onChange={(v) => { setTab(v); setPage(1); }} tabs={[{ value: 'all', label: 'All transactions' }, { value: 'qr', label: 'QR transactions' }, { value: 'refunds', label: 'Refunds' }, { value: 'reconciliation', label: 'Reconciliation' }, { value: 'suspicious', label: 'Suspicious' }, { value: 'providers', label: 'Providers' }]} />
      {['all', 'qr'].includes(tab) && <>
        <div className="mb-3 flex flex-wrap gap-2"><Input className="!w-72" placeholder="Reference or provider ref" value={search} onChange={(e) => setSearch(e.target.value)} /><Select className="!w-56" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={['succeeded', 'pending_provider', 'awaiting_member', 'awaiting_business', 'failed', 'expired', 'cancelled', 'refunded', 'partially_refunded'].map((s) => ({ value: s, label: humanize(s) }))} /></div>
        <Card pad={false}><div className="p-2"><Table rows={list.data?.items} onRow={(r: any) => (window.location.href = `/admin/payments/${r.reference}`)} columns={[
          { key: 'r', label: 'Reference', render: (r: any) => <><Link href={`/admin/payments/${r.reference}`} className="font-mono text-xs hover:text-hide">{r.reference}</Link><div className="text-xs text-ink/50">{humanize(r.kind)} · {humanize(r.source)}</div></> },
          { key: 'd', label: 'Created', render: (r: any) => dateTime(r.createdAt) }, { key: 'b', label: 'Business', render: (r: any) => r.business ?? 'Platform' }, { key: 'p', label: 'Payer', render: (r: any) => r.payer ?? '—' },
          { key: 'f', label: 'Amount', render: (r: any) => <>{money(r.finalMinor, r.currency)}{r.discountMinor > 0 && <div className="text-xs text-success">−{money(r.discountMinor, r.currency)}</div>}</> },
          { key: 'c', label: 'Commission', render: (r: any) => money(r.commissionMinor, r.currency) }, { key: 'pr', label: 'Provider', render: (r: any) => r.provider ?? '—' },
          { key: 's', label: 'Status', render: (r: any) => <Badge status={r.status} /> },
        ]} /></div></Card>
        {list.data && list.data.pages > 1 && <div className="mt-4 flex justify-center gap-3"><Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><Button variant="secondary" disabled={page >= list.data.pages} onClick={() => setPage(page + 1)}>Next</Button></div>}
      </>}
      {tab === 'refunds' && <Card pad={false}><div className="p-2"><Table rows={refunds.data} empty="No refunds" columns={[
        { key: 'r', label: 'Payment', render: (r: any) => <Link className="font-mono text-xs link" href={`/admin/payments/${r.reference}`}>{r.reference}</Link> }, { key: 'b', label: 'Business', render: (r: any) => r.business ?? '—' },
        { key: 'a', label: 'Amount', render: (r: any) => money(r.r.amountMinor, r.currency) }, { key: 'reason', label: 'Reason', render: (r: any) => r.r.reason },
        { key: 'd', label: 'Requested', render: (r: any) => dateTime(r.r.createdAt) }, { key: 's', label: 'Status', render: (r: any) => <Badge status={r.r.status} /> },
        { key: 'x', label: '', render: (r: any) => r.r.status === 'requested' && me?.permissions.includes('payments.refund') ? <div className="flex gap-1"><Button className="px-2 py-1 text-xs" busy={busy} onClick={() => run(async () => { await post(`/admin/refunds/${r.r.id}/decision`, { decision: 'approve' }); refunds.reload(); }, 'Refund processed')}>Approve</Button><Button variant="secondary" className="px-2 py-1 text-xs" onClick={() => run(async () => { await post(`/admin/refunds/${r.r.id}/decision`, { decision: 'reject' }); refunds.reload(); })}>Reject</Button></div> : null },
      ]} /></div></Card>}
      {tab === 'reconciliation' && <>
        <div className="mb-3"><Input type="date" className="!w-auto" value={day} onChange={(e) => setDay(e.target.value)} /></div>
        {!recon.data ? <Loading /> : <div className="space-y-5">
          <Card title="Settled by provider"><Table rows={recon.data.summary} empty="No settled payments that day" columns={[{ key: 'provider', label: 'Provider' }, { key: 'currency', label: 'Currency' }, { key: 'settled', label: 'Payments' }, { key: 'a', label: 'Amount', render: (r: any) => money(r.amount_minor, r.currency) }, { key: 'f', label: 'Fees', render: (r: any) => money(r.fees_minor, r.currency) }, { key: 'rf', label: 'Refunded', render: (r: any) => money(r.refunded_minor, r.currency) }]} /></Card>
          <Card title="Settled without a verified provider callback">{recon.data.settledWithoutVerifiedCallback.length ? <Table rows={recon.data.settledWithoutVerifiedCallback} columns={[{ key: 'reference', label: 'Reference' }, { key: 'provider', label: 'Provider' }, { key: 'a', label: 'Amount', render: (r: any) => money(r.final_minor, r.currency) }]} /> : <Notice tone="success">None — every settled payment matches a signature-verified callback.</Notice>}</Card>
          <Card title="Stuck awaiting provider (> 30 min)"><Table rows={recon.data.stuckPending} empty="None" columns={[{ key: 'reference', label: 'Reference' }, { key: 'provider', label: 'Provider' }, { key: 'a', label: 'Amount', render: (r: any) => money(r.final_minor, r.currency) }, { key: 'u', label: 'Since', render: (r: any) => dateTime(r.updated_at) }]} /></Card>
          <Card title="Callback anomalies"><Table rows={recon.data.anomalies} empty="None" columns={[{ key: 'provider', label: 'Provider' }, { key: 'providerEventId', label: 'Event' }, { key: 'result', label: 'Result', render: (r: any) => <Badge status="failed">{humanize(r.result)}</Badge> }, { key: 'd', label: 'Received', render: (r: any) => dateTime(r.receivedAt) }]} /></Card>
        </div>}
      </>}
      {tab === 'suspicious' && (!sus.data ? <Loading /> : <div className="space-y-5">
        <Card title="Rejected / anomalous callbacks"><Table rows={sus.data.callbacks} empty="None" columns={[{ key: 'provider', label: 'Provider' }, { key: 'providerEventId', label: 'Event' }, { key: 'r', label: 'Result', render: (r: any) => <Badge status="failed">{humanize(r.result)}</Badge> }, { key: 'sv', label: 'Signature', render: (r: any) => (r.signatureValid ? 'valid' : 'INVALID') }, { key: 'd', label: 'Received', render: (r: any) => dateTime(r.receivedAt) }]} /></Card>
        <Card title="Repeated wrong PINs (24h)"><Table rows={sus.data.pinLockouts} empty="None" columns={[{ key: 'actor_id', label: 'User' }, { key: 'failures', label: 'Failures' }, { key: 'l', label: 'Last', render: (r: any) => dateTime(r.last) }]} /></Card>
        <Card title="High velocity payers (1h, ≥10 payments)"><Table rows={sus.data.highVelocity} empty="None" columns={[{ key: 'payer_user_id', label: 'User' }, { key: 'payments', label: 'Payments' }, { key: 'u', label: 'USD', render: (r: any) => money(r.usd_minor, 'USD') }]} /></Card>
      </div>)}
      {tab === 'providers' && <>
        <div className="mb-3"><Notice tone="warning">Real payment providers stay disabled until merchant agreements, regulatory clearance and credentials are in place, and the deployment explicitly allows live financial services. See docs/INTEGRATIONS.md.</Notice></div>
        <Card pad={false}><div className="p-2"><Table rows={providers.data} columns={[
          { key: 'name', label: 'Provider', render: (p: any) => <><div className="font-medium">{p.name}</div><div className="text-xs text-ink/50">{p.code} · {p.countryCode ?? 'all countries'}</div></> },
          { key: 'm', label: 'Mode', render: (p: any) => <Badge status={p.mode} /> }, { key: 'f', label: 'Fee', render: (p: any) => `${(p.feeBps / 100).toFixed(2)}%` },
          { key: 'c', label: 'Integration', render: (p: any) => p.configured ? <Badge status="active">Ready</Badge> : <div className="max-w-sm text-xs text-ink/60">Missing: {p.missing.join(', ')}</div> },
          { key: 'e', label: 'Enabled', render: (p: any) => <button disabled={!me?.permissions.includes('settings.manage')} onClick={() => run(async () => { await patch(`/admin/payment-providers/${p.code}`, { enabled: !p.enabled }); providers.reload(); })}><Badge status={p.enabled ? 'active' : 'disabled'} /></button> },
        ]} /></div></Card>
      </>}
    </>
  );
}
export default function Page() { return <Suspense fallback={<Loading />}><Payments /></Suspense>; }
