'use client';
import { useState } from 'react';
import { Badge, Button, Card, Field, Input, Loading, Modal, Notice, PageHeader, Select, Stat, Table, Tabs, Textarea } from '@/components/ui';
import { post } from '@/lib/api';
import { date, dateTime, humanize, usd } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function BnplAdmin() {
  const { data, reload } = useApi('/admin/bnpl');
  const repayments = useApi('/admin/bnpl/repayments');
  const { busy, run } = useAction();
  const [tab, setTab] = useState<'applications' | 'accounts' | 'repayments' | 'risk'>('applications');
  const [app, setApp] = useState<any>(null);
  const [acct, setAcct] = useState<any>(null);
  const [f, setF] = useState<any>({});
  if (!data) return <Loading />;
  const t = data.totals;
  return (
    <>
      <PageHeader title="BNPL – VIP credit" />
      <div className="mb-4 flex flex-wrap gap-2">{data.countries.map((c: any) => <Badge key={c.code} status={c.bnplMode}>{c.name}: {humanize(c.bnplMode)}{c.bnplLicenseRef ? ` (${c.bnplLicenseRef})` : ''}</Badge>)}</div>
      {data.countries.every((c: any) => c.bnplMode !== 'live') && <div className="mb-4"><Notice tone="warning">No country is live. BNPL is either disabled or in sandbox until licensing is complete (switch per country under Countries & cities).</Notice></div>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total credit approved" value={usd(t.approved_limit_usd_minor)} tone="brown" /><Stat label="Total credit used" value={usd(t.total_used_usd_minor)} />
        <Stat label="Outstanding" value={usd(t.outstanding_usd_minor)} tone="dark" /><Stat label="Repaid" value={usd(t.total_repaid_usd_minor)} />
        <Stat label="Overdue" value={usd(t.overdue_usd_minor)} hint={`${t.overdue_accounts} accounts`} /><Stat label="Active accounts" value={t.active_accounts} />
        <Stat label="Suspended / defaulted" value={`${t.suspended_accounts} / ${t.defaulted_accounts}`} /><Stat label="Pending applications" value={t.pending_applications} />
      </div>
      <div className="mt-6"><Tabs value={tab} onChange={setTab} tabs={[{ value: 'applications', label: 'Applications' }, { value: 'accounts', label: 'Accounts' }, { value: 'repayments', label: 'Repayments' }, { value: 'risk', label: 'Risk report' }]} /></div>
      {tab === 'applications' && <Card pad={false}><div className="p-2"><Table rows={data.applications} empty="No applications" columns={[
        { key: 'm', label: 'Member', render: (r: any) => <>{r.name}<div className="font-mono text-xs text-ink/50">{r.memberNumber}</div></> },
        { key: 'l', label: 'Requested', render: (r: any) => usd(r.a.requestedLimitUsdMinor) }, { key: 's', label: 'Risk score', render: (r: any) => <b className={r.a.riskScore >= 60 ? 'text-success' : r.a.riskScore >= 40 ? 'text-warning' : 'text-danger'}>{r.a.riskScore} · {humanize(r.a.assessment?.recommendation)}</b> },
        { key: 'd', label: 'Applied', render: (r: any) => dateTime(r.a.createdAt) }, { key: 'st', label: 'Status', render: (r: any) => <Badge status={r.a.status} /> },
        { key: 'x', label: '', render: (r: any) => <button className="link text-sm" onClick={() => { setApp(r); setF({ limitUsd: (r.a.requestedLimitUsdMinor / 100).toString(), note: '' }); }}>{r.a.status === 'submitted' ? 'Review' : 'View'}</button> },
      ]} /></div></Card>}
      {tab === 'accounts' && <Card pad={false}><div className="p-2"><Table rows={data.accounts} empty="No accounts" columns={[
        { key: 'm', label: 'Member', render: (a: any) => <>{a.full_name}<div className="font-mono text-xs text-ink/50">{a.member_number}</div></> },
        { key: 'l', label: 'Limit', render: (a: any) => usd(a.limit_usd_minor) }, { key: 'o', label: 'Outstanding', render: (a: any) => usd(a.outstanding_usd_minor) },
        { key: 'n', label: 'Next due', render: (a: any) => <>{date(a.next_due)}{a.overdue && <Badge status="overdue" />}</> },
        { key: 's', label: 'Status', render: (a: any) => <><Badge status={a.status} />{a.status_reason && <div className="text-xs text-ink/50">{a.status_reason}</div>}</> },
        { key: 'x', label: '', render: (a: any) => <button className="link text-sm" onClick={() => { setAcct(a); setF({ status: a.status, limitUsd: (a.limit_usd_minor / 100).toString(), reason: '' }); }}>Manage</button> },
      ]} /></div></Card>}
      {tab === 'repayments' && <Card pad={false}><div className="p-2"><Table rows={repayments.data} empty="No repayments" columns={[{ key: 'n', label: 'Member', render: (r: any) => r.name }, { key: 'a', label: 'Applied (USD)', render: (r: any) => usd(r.t.amountUsdMinor) }, { key: 'l', label: 'Paid', render: (r: any) => `${r.t.currency} ${(r.t.originalMinor / 100).toFixed(2)}` }, { key: 'd', label: 'Date', render: (r: any) => dateTime(r.t.createdAt) }]} /></div></Card>}
      {tab === 'risk' && <Card title="Applications by risk band"><Table rows={data.riskReport} columns={[{ key: 'band', label: 'Band', render: (r: any) => humanize(r.band) }, { key: 'status', label: 'Decision', render: (r: any) => <Badge status={r.status} /> }, { key: 'n', label: 'Count' }]} /></Card>}
      <Modal open={!!app} onClose={() => setApp(null)} title="Credit application" wide>
        {app && <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div><div className="font-display text-lg font-bold">{app.name}</div><div className="text-sm">Requested {usd(app.a.requestedLimitUsdMinor)} · agreement {app.a.agreementVersion} accepted {dateTime(app.a.agreementAcceptedAt)}</div></div>
            <div className="rounded-xl bg-chalk p-3 dark:bg-white/5"><div className="font-display text-3xl font-bold">{app.a.riskScore}/100</div><div className="text-sm">Recommendation: <b>{humanize(app.a.assessment?.recommendation)}</b></div></div>
          </div>
          <Table rows={app.a.assessment?.factors ?? []} columns={[{ key: 'factor', label: 'Factor' }, { key: 'points', label: 'Points' }]} />
          {app.a.status === 'submitted' ? <>
            <div className="grid gap-3 sm:grid-cols-2"><Field label="Approved limit (USD)"><Input value={f.limitUsd} onChange={(e) => setF({ ...f, limitUsd: e.target.value })} /></Field><Field label="Decision note"><Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field></div>
            <div className="flex gap-2"><Button busy={busy} onClick={() => run(async () => { await post(`/admin/bnpl/applications/${app.a.id}/decision`, { decision: 'approve', limitUsd: f.limitUsd, note: f.note || undefined }); setApp(null); reload(); }, 'Credit approved')}>Approve</Button><Button variant="danger" busy={busy} onClick={() => run(async () => { await post(`/admin/bnpl/applications/${app.a.id}/decision`, { decision: 'reject', note: f.note || undefined }); setApp(null); reload(); }, 'Rejected')}>Reject</Button></div>
          </> : <p>Decided {dateTime(app.a.decidedAt)}: <Badge status={app.a.status} /> {app.a.decisionNote}</p>}
        </div>}
      </Modal>
      <Modal open={!!acct} onClose={() => setAcct(null)} title={`Account – ${acct?.full_name}`}>
        <div className="space-y-4">
          <Field label="Status"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={['active', 'suspended', 'defaulted', 'closed'].map((s) => ({ value: s, label: humanize(s) }))} /></Field>
          <Field label="Credit limit (USD)"><Input value={f.limitUsd} onChange={(e) => setF({ ...f, limitUsd: e.target.value })} /></Field>
          <Field label="Reason (sent to member)"><Textarea value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
          <Button className="w-full" busy={busy} disabled={(f.reason ?? '').length < 3} onClick={() => run(async () => { await post(`/admin/bnpl/accounts/${acct.id}/status`, { status: f.status, limitUsd: f.limitUsd, reason: f.reason }); setAcct(null); reload(); }, 'Account updated')}>Save</Button>
        </div>
      </Modal>
    </>
  );
}
