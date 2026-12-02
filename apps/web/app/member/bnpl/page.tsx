'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, Button, Card, Field, Input, Loading, Notice, PageHeader, Progress, SandboxBanner, Stat, Table } from '@/components/ui';
import { post } from '@/lib/api';
import { date, dateTime, humanize, money, usd } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function BnplPage() {
  const { data: d, reload } = useApi('/bnpl');
  const router = useRouter();
  const { busy, run } = useAction();
  const [limit, setLimit] = useState('50');
  const [agree, setAgree] = useState(false);
  const [amount, setAmount] = useState('');
  if (!d) return <Loading />;
  const a = d.account;

  return (
    <>
      <PageHeader title="VIP Credit" subtitle="Buy now, pay later — for approved VIP members. No interest, no fees." />
      {d.eligibility.sandbox && <div className="mb-4"><SandboxBanner text="VIP Credit is running in sandbox mode while regulatory authorisation is pending. No real credit is extended." /></div>}
      {!d.eligibility.available && <Notice tone="warning">{d.eligibility.message}</Notice>}

      {a ? (
        <>
          <div className="rounded-3xl p-6 text-chalk" style={{ background: 'linear-gradient(135deg,#1F1A16,#5a3018)' }}>
            <div className="flex items-center justify-between"><span className="text-sm uppercase tracking-widest text-acacia">Available credit</span><Badge status={a.status} /></div>
            <div className="mt-1 font-display text-5xl font-bold">{usd(a.availableUsdMinor)}</div>
            <div className="mt-4"><Progress value={(a.outstandingUsdMinor / Math.max(1, a.limitUsdMinor)) * 100} tone="gold" /></div>
            <div className="mt-2 flex justify-between text-sm text-chalk/75"><span>Used {usd(a.outstandingUsdMinor)}</span><span>Limit {usd(a.limitUsdMinor)}</span></div>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Credit limit" value={usd(a.limitUsdMinor)} />
            <Stat label="Outstanding" value={usd(a.outstandingUsdMinor)} />
            <Stat label="Next due" value={a.nextDueDate ? date(a.nextDueDate) : '—'} />
            <Stat label="Account" value={humanize(a.status)} tone={a.overdue ? 'brown' : undefined} hint={a.overdue ? 'Overdue — please repay' : undefined} />
          </div>
          {a.outstandingUsdMinor > 0 && (
            <Card title="Make a repayment" className="mt-5">
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Amount (USD)" hint={`Outstanding ${usd(a.outstandingUsdMinor)}`}><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={(a.outstandingUsdMinor / 100).toFixed(2)} /></Field>
                <Button busy={busy} disabled={!amount} onClick={() => run(async () => { const r = await post('/bnpl/repay', { amountUsd: amount }); router.push(`/member/pay/${r.paymentReference}`); })}>Repay amount</Button>
                <Button variant="secondary" busy={busy} onClick={() => run(async () => { const r = await post('/bnpl/repay', { full: true }); router.push(`/member/pay/${r.paymentReference}`); })}>Repay full balance</Button>
              </div>
            </Card>
          )}
          <Card title="Credit history" className="mt-5" pad={false}><div className="p-2">
            <Table rows={d.transactions} empty="No transactions" columns={[
              { key: 'd', label: 'Date', render: (r: any) => dateTime(r.createdAt) },
              { key: 't', label: 'Type', render: (r: any) => humanize(r.type) },
              { key: 'a', label: 'Amount (USD)', render: (r: any) => <span className={r.type === 'purchase' ? '' : 'text-success'}>{r.type === 'purchase' ? '' : '−'}{usd(Math.abs(r.amountUsdMinor))}</span> },
              { key: 'l', label: 'Local', render: (r: any) => (r.originalMinor ? money(r.originalMinor, r.currency) : '—') },
              { key: 'r', label: 'Repaid', render: (r: any) => (r.type === 'purchase' ? usd(r.repaidUsdMinor) : '—') },
              { key: 'due', label: 'Due', render: (r: any) => (r.dueDate ? date(r.dueDate) : '—') },
              { key: 's', label: 'Status', render: (r: any) => <Badge status={r.status} /> },
            ]} />
          </div></Card>
        </>
      ) : d.application?.status === 'submitted' ? (
        <Card className="mt-4"><Badge status="submitted" /><p className="mt-2">Your VIP Credit application for {usd(d.application.requestedLimitUsdMinor)} is being reviewed.</p></Card>
      ) : d.eligibility.available ? (
        <Card title="Apply for VIP Credit" className="mt-4">
          {d.application?.status === 'rejected' && <div className="mb-4"><Notice tone="warning">Your previous application was not approved{d.application.decisionNote ? `: ${d.application.decisionNote}` : '.'}</Notice></div>}
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-4">
              <Field label="Requested limit (USD)" hint={`Maximum ${usd(d.maxLimitUsdMinor)}`}><Input type="number" min={5} max={d.maxLimitUsdMinor / 100} value={limit} onChange={(e) => setLimit(e.target.value)} /></Field>
              <Notice>Repay each purchase within {d.repaymentDays} days. GAMBER charges no interest, fees or penalties. Repayments restore your available credit.</Notice>
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 accent-[#6B3A1E]" /><span>I have read and accept the VIP Credit Agreement ({d.agreement.version}) and consent to a credit assessment using my GAMBER profile, purchase history and guarantor information.</span></label>
              <Button busy={busy} disabled={!agree} onClick={() => run(async () => { await post('/bnpl/apply', { requestedLimitUsd: limit, acceptAgreement: true, agreementVersion: d.agreement.version }); reload(); }, 'Application submitted')}>Submit application</Button>
            </div>
            <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl bg-chalk p-4 font-sans text-sm dark:bg-white/5">{d.agreement.text}</pre>
          </div>
        </Card>
      ) : null}
    </>
  );
}
