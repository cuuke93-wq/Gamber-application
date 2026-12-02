'use client';
import { useCallback, useState } from 'react';
import { useBusiness } from '@/components/role-shells';
import { Badge, Button, Card, Field, Input, Loading, Notice, PageHeader, QrSvg, Table, Tabs } from '@/components/ui';
import { post } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { useAction, useApi, usePoll } from '@/lib/hooks';

export default function QrPos() {
  const { id, business, can } = useBusiness();
  const [tab, setTab] = useState<'charge' | 'static' | 'verify'>('charge');
  const qr = useApi(tab === 'static' ? `/businesses/${id}/qr` : null);
  const pending = useApi(`/businesses/${id}/pos/pending`);
  const { busy, run } = useAction();
  const [amount, setAmount] = useState('');
  const [desc, setDesc] = useState('');
  const [request, setRequest] = useState<any>(null);
  const [cardPayload, setCardPayload] = useState('');
  const [card, setCard] = useState<any>(null);
  const live = useApi(request ? `/payments/${request.intent.reference}` : null);
  const refresh = useCallback(() => { pending.reload(); if (request) live.reload(); }, [pending, live, request]);
  usePoll(refresh, 3000, true);
  if (!business) return <Loading />;
  const current = live.data;
  const paid = current?.status === 'succeeded';
  const closed = current && ['failed', 'expired', 'cancelled'].includes(current.status);

  return (
    <>
      <PageHeader title="QR code & point of sale" subtitle="Create a payment request for a customer, or let them scan your static code." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'charge', label: 'Charge a customer' }, { value: 'static', label: 'Static QR code' }, { value: 'verify', label: 'Verify member card' }]} />
      {tab === 'charge' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="New payment request">
            {!request ? (
              <div className="space-y-4">
                <Field label={`Amount (${business.currency})`}><Input inputMode="decimal" className="!text-3xl font-bold" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" autoFocus /></Field>
                <Field label="Description (optional)"><Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. Groceries, table 4" /></Field>
                <Button className="w-full py-3" busy={busy} disabled={!(Number(amount) > 0)} onClick={() => run(async () => setRequest(await post(`/businesses/${id}/pos/requests`, { amount, description: desc || undefined })))}>Generate QR</Button>
                <p className="text-xs text-ink/55">The QR contains a one-time reference that expires in 10 minutes. The member&apos;s discount is applied automatically when they scan.</p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 text-center">
                <div className="font-display text-3xl font-bold">{money(request.intent.originalMinor, business.currency)}</div>
                {paid ? (
                  <><div className="flex h-20 w-20 items-center justify-center rounded-full bg-success text-4xl text-white">✓</div><div className="font-display text-xl font-bold">Paid {money(current.finalMinor, business.currency)}</div>{current.receiptNumber && <a className="link text-sm" href={`/receipts/${current.receiptNumber}`}>Receipt {current.receiptNumber}</a>}</>
                ) : closed ? (
                  <Notice tone="danger">Payment {current.status}. Create a new request.</Notice>
                ) : (
                  <>
                    <QrSvg svg={request.svg} size={260} />
                    <div className="text-sm">{current?.status === 'pending_provider' ? 'Customer is authorising the payment…' : current?.claimed ? `Member scanned · pays ${money(current.finalMinor, business.currency)} after discount` : 'Ask the customer to scan with the GAMBER app'}</div>
                    <div className="font-mono text-xs text-ink/50">{request.intent.reference}</div>
                    <details className="w-full max-w-xs text-left text-xs"><summary className="cursor-pointer text-ink/60">Camera not working? Show code</summary><code data-testid="pay-code" className="mt-1 block break-all rounded bg-chalk p-2 dark:bg-white/5">{request.payload}</code></details>
                  </>
                )}
                <div className="flex gap-2">
                  {!paid && !closed && <Button variant="secondary" onClick={() => run(async () => { await post(`/payments/${request.intent.reference}/cancel`); setRequest(null); })}>Cancel</Button>}
                  <Button onClick={() => { setRequest(null); setAmount(''); setDesc(''); }}>New request</Button>
                </div>
              </div>
            )}
          </Card>
          <Card title="Live payments">
            <Table rows={pending.data} empty="No open payments" columns={[
              { key: 'r', label: 'Ref', render: (r: any) => <><div className="font-mono text-xs">{r.reference}</div><div className="text-xs text-ink/50">{dateTime(r.createdAt)}</div></> },
              { key: 'm', label: 'Member', render: (r: any) => r.memberNumber ?? '—' },
              { key: 'a', label: 'Amount', render: (r: any) => <>{money(r.originalMinor, r.currency)}{r.discountMinor > 0 && <div className="text-xs text-success">pays {money(r.finalMinor, r.currency)}</div>}</> },
              { key: 's', label: 'Status', render: (r: any) => <Badge status={r.status} /> },
              { key: 'x', label: '', render: (r: any) => r.status === 'awaiting_business' ? <div className="flex gap-1"><Button className="px-2 py-1 text-xs" onClick={() => run(async () => { await post(`/businesses/${id}/pos/${r.reference}/confirm`, { confirm: true }); pending.reload(); }, 'Amount confirmed')}>Confirm</Button><Button variant="secondary" className="px-2 py-1 text-xs" onClick={() => run(async () => { await post(`/businesses/${id}/pos/${r.reference}/confirm`, { confirm: false }); pending.reload(); })}>Reject</Button></div> : null },
            ]} />
            <p className="mt-3 text-xs text-ink/55">Static-QR payments appear here as “awaiting business” — confirm the amount the member entered matches the bill.</p>
          </Card>
        </div>
      )}
      {tab === 'static' && (
        <Card>
          {!qr.data ? <Loading /> : (
            <div className="grid items-center gap-8 md:grid-cols-2">
              <div id="print-qr" className="mx-auto flex flex-col items-center rounded-3xl bg-hide p-8 text-chalk">
                <div className="wordmark text-2xl">GAMBER</div>
                <div className="mb-4 text-sm text-acacia">Scan to pay · members save</div>
                <QrSvg svg={qr.data.svg} size={260} />
                <div className="mt-4 font-display text-xl font-bold">{business.name}</div>
                <div className="font-mono text-sm text-chalk/70">{qr.data.code} · v{qr.data.version}</div>
              </div>
              <div className="space-y-3">
                <Notice>Customers scan this code and enter the amount. You must confirm the amount before they can pay.</Notice>
                <a className="btn-primary w-full" href={qr.data.png} download={`gamber-qr-${qr.data.code}.png`}>Download PNG</a>
                <button className="btn-secondary w-full" onClick={() => window.print()}>Print</button>
                {can('settings.manage') && <Button variant="danger" className="w-full" busy={busy} onClick={() => confirm('Replace your QR code? All printed copies will stop working.') && run(async () => { await post(`/businesses/${id}/qr/rotate`); qr.reload(); }, 'New QR code issued')}>Replace QR code (if tampered)</Button>}
              </div>
            </div>
          )}
        </Card>
      )}
      {tab === 'verify' && (
        <Card title="Verify a membership card">
          <div className="flex flex-wrap gap-2"><Input className="flex-1" placeholder="Paste or scan card code (GAMBER:M:…)" value={cardPayload} onChange={(e) => setCardPayload(e.target.value)} /><Button busy={busy} onClick={() => run(async () => setCard(await post('/cards/verify', { payload: cardPayload, businessId: id })))}>Verify</Button></div>
          {card && <div className="mt-4">{card.valid ? <Notice tone="success">✓ Valid {card.level?.toUpperCase()} member — {card.fullName} ({card.memberNumber})</Notice> : <Notice tone="danger">✗ {card.reason}</Notice>}</div>}
        </Card>
      )}
    </>
  );
}
