'use client';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Notice, PageHeader, SandboxBanner } from '@/components/ui';
import { LogoMark } from '@/components/brand';
import { post } from '@/lib/api';
import { humanize, money, pct } from '@/lib/format';
import { useAction, useApi, useAuth, usePoll } from '@/lib/hooks';

export function PaymentView({ reference: ref, doneHref }: { reference: string; doneHref?: string }) {
  const { me } = useAuth();
  const { data: i, error, reload } = useApi(`/payments/${ref}`);
  const { busy, run } = useAction();
  const [method, setMethod] = useState('');
  const [pin, setPin] = useState('');
  const [phone, setPhone] = useState(me?.phone ?? '');
  const [instructions, setInstructions] = useState('');
  const idempotencyKey = useMemo(() => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`), []);
  const waiting = !!i && ['awaiting_business', 'pending_provider'].includes(i.status);
  const poll = useCallback(() => { reload(); }, [reload]);
  usePoll(poll, 2500, waiting);

  if (error) return <ErrorBox error={error} />;
  if (!i) return <Loading />;
  const methods = i.methods ?? [];
  const selected = methods.find((m: any) => m.code === method);
  const kindLabel = { order: 'Online order', qr: 'In-store payment', hotel: 'Hotel reservation', bnpl_repayment: 'VIP Credit repayment', subscription: 'Subscription', advertising: 'Advertising', appointment: 'Consultation', service: 'Service' }[i.kind as string] ?? i.kind;

  const pay = () => run(async () => {
    const r = await post(`/payments/${ref}/pay`, { method, pin, idempotencyKey, phone: selected?.requiresPhone ? phone : undefined });
    setInstructions(r.instructions ?? '');
    setPin('');
    await reload();
  });
  const simulate = (outcome: 'approve' | 'decline') => run(async () => { await post(`/payments/${ref}/sandbox`, { outcome }); await reload(); });

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Payment" subtitle={kindLabel} />
      <Card>
        <div className="flex items-center gap-3">
          <LogoMark size={48} />
          <div className="flex-1"><div className="font-display text-lg font-bold">{i.business?.name ?? 'GAMBER'}</div><div className="text-sm text-ink/60">{i.description}</div></div>
          <Badge status={i.status} />
        </div>
        <div className="mt-5 space-y-2 rounded-2xl bg-chalk p-4 dark:bg-white/5">
          <div className="flex justify-between"><span>Original amount</span><span>{money(i.originalMinor, i.currency)}</span></div>
          <div className="flex justify-between text-success"><span>{i.membershipLevel ? `${humanize(i.membershipLevel)} member discount (${pct(i.discountBps)})` : 'Discount'}</span><span>−{money(i.discountMinor, i.currency)}</span></div>
          <div className="flex justify-between border-t border-chalk-200 pt-2 font-display text-2xl font-bold dark:border-white/10"><span>To pay</span><span>{money(i.finalMinor, i.currency)}</span></div>
          <div className="text-xs text-ink/50">Ref {i.reference} · expires {new Date(i.expiresAt).toLocaleTimeString()}</div>
        </div>

        {i.status === 'awaiting_business' && <div className="mt-5"><Notice>Waiting for the cashier at {i.business?.name} to confirm this amount…</Notice></div>}

        {i.status === 'awaiting_member' && (
          <div className="mt-5 space-y-4">
            {!me?.hasPin && <Notice tone="warning">You need a payment PIN. <Link href="/settings" className="link">Set it in settings</Link>.</Notice>}
            <div>
              <div className="mb-2 text-sm font-medium">Payment method</div>
              <div className="space-y-2">
                {methods.map((m: any) => (
                  <label key={m.code} className={`flex items-center gap-3 rounded-xl p-3 ring-1 ${m.available ? 'cursor-pointer ring-chalk-200 hover:ring-acacia dark:ring-white/10' : 'opacity-50 ring-chalk-200 dark:ring-white/10'} ${method === m.code ? '!ring-2 !ring-hide' : ''}`}>
                    <input type="radio" name="m" disabled={!m.available} checked={method === m.code} onChange={() => setMethod(m.code)} className="accent-[#6B3A1E]" />
                    <span className="flex-1 font-medium">{m.name}</span>
                    {!m.available && <span className="text-xs">{m.reason}</span>}
                  </label>
                ))}
              </div>
            </div>
            {method === 'sandbox' && <SandboxBanner />}
            {selected?.requiresPhone && <Field label="Mobile money number"><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>}
            <Field label="Payment PIN"><Input type="password" inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} autoComplete="off" /></Field>
            <Button className="w-full py-3" busy={busy} disabled={!method || pin.length < 4} onClick={pay}>Pay {money(i.finalMinor, i.currency)}</Button>
            <button className="btn-ghost w-full" onClick={() => run(async () => { await post(`/payments/${ref}/cancel`); await reload(); })}>Cancel</button>
          </div>
        )}

        {i.status === 'pending_provider' && (
          <div className="mt-5 space-y-4">
            <Notice>{instructions || 'Approve the payment prompt sent by your payment provider. This page updates automatically.'}</Notice>
            {i.sandbox && (
              <div className="rounded-2xl border-2 border-dashed border-sky-700/40 p-4">
                <SandboxBanner text="Simulate the customer's response on their phone." />
                <div className="mt-3 grid grid-cols-2 gap-3"><Button busy={busy} onClick={() => simulate('approve')}>Approve</Button><Button variant="secondary" busy={busy} onClick={() => simulate('decline')}>Decline</Button></div>
              </div>
            )}
            <div className="flex items-center justify-center gap-2 text-sm text-ink/60"><span className="h-4 w-4 animate-spin rounded-full border-2 border-hide border-t-transparent" />Waiting for provider confirmation…</div>
          </div>
        )}

        {i.status === 'succeeded' && (
          <div className="mt-6 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-success text-3xl text-white">✓</div>
            <div className="mt-3 font-display text-2xl font-bold">Payment confirmed</div>
            {i.discountMinor > 0 && <p className="text-success">You saved {money(i.discountMinor, i.currency)}</p>}
            <div className="mt-5 flex justify-center gap-3">
              {i.receiptNumber && <Link href={`${doneHref ? '/receipts' : '/member/receipts'}/${i.receiptNumber}`} className="btn-primary">View receipt</Link>}
              <Link href={doneHref ?? (i.kind === 'bnpl_repayment' ? '/member/bnpl' : i.kind === 'hotel' ? '/member/reservations' : i.kind === 'order' ? '/member/orders' : '/member')} className="btn-secondary">Done</Link>
            </div>
          </div>
        )}
        {['failed', 'expired', 'cancelled'].includes(i.status) && <div className="mt-5"><Notice tone="danger">This payment {i.status === 'failed' ? `failed${i.failureReason ? `: ${i.failureReason}` : ''}` : `was ${i.status}`}. No money was taken.</Notice></div>}
      </Card>
    </div>
  );
}
