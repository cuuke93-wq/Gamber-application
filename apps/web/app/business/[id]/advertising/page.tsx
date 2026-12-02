'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useBusiness } from '@/components/role-shells';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Table, Textarea } from '@/components/ui';
import { post } from '@/lib/api';
import { date, humanize, money, today } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function Advertising() {
  const { id, business } = useBusiness();
  const pkgs = useApi('/ad-packages');
  const campaigns = useApi(`/businesses/${id}/campaigns`);
  const products = useApi(`/businesses/${id}/products`);
  const router = useRouter();
  const { busy, run } = useAction();
  const [pkg, setPkg] = useState<any>(null);
  const [f, setF] = useState<any>({ title: '', body: '', productId: '', startsAt: today() });
  if (!pkgs.data || !business) return <Loading />;
  const available = pkgs.data.filter((p: any) => !(p.placement === 'featured_hotel' && business.kind !== 'hotel') && !(p.placement === 'featured_hospital' && business.kind !== 'hospital'));
  return (
    <>
      <PageHeader title="Advertising & promotions" subtitle="Reach more members. Every advertisement is reviewed by GAMBER before it goes live." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {available.map((p: any) => (
          <div key={p.id} className="card flex flex-col p-5">
            <div className="label">{humanize(p.placement)}</div>
            <div className="mt-1 font-display text-lg font-bold">{p.name}</div>
            <div className="mt-2 font-display text-2xl font-bold">{money(p.prices[business.currency], business.currency)}</div>
            <div className="text-sm text-ink/60">{p.durationDays} days</div>
            <Button className="mt-4" onClick={() => setPkg(p)}>Create campaign</Button>
          </div>
        ))}
      </div>
      <Card title="Your campaigns" className="mt-6" pad={false}><div className="p-2"><Table rows={campaigns.data} empty="No campaigns yet" columns={[
        { key: 't', label: 'Campaign', render: (r: any) => <><div className="font-medium">{r.c.title}</div><div className="text-xs text-ink/50">{r.pkg}</div></> },
        { key: 'd', label: 'Runs', render: (r: any) => `${date(r.c.startsAt)} – ${date(r.c.endsAt)}` },
        { key: 'p', label: 'Price', render: (r: any) => money(r.c.priceMinor, r.c.currency) },
        { key: 's', label: 'Status', render: (r: any) => <><Badge status={r.c.status} />{r.c.reviewNote && <div className="text-xs text-ink/50">{r.c.reviewNote}</div>}</> },
        { key: 'a', label: '', render: (r: any) => r.c.status === 'pending_payment' && r.reference ? <a className="link text-sm" href={`/business/${id}/pay/${r.reference}`}>Pay</a> : null },
      ]} /></div></Card>
      <Modal open={!!pkg} onClose={() => setPkg(null)} title={pkg?.name ?? ''}>
        <div className="space-y-4">
          <Field label="Headline"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={80} /></Field>
          <Field label="Text"><Textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} maxLength={300} /></Field>
          {pkg?.placement === 'featured_product' && <Field label="Product"><Select value={f.productId} onChange={(e) => setF({ ...f, productId: e.target.value })} placeholder="Select" options={(products.data ?? []).map((p: any) => ({ value: p.id, label: p.name }))} /></Field>}
          <Field label="Start date"><Input type="date" min={today()} value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} /></Field>
          <Button className="w-full" busy={busy} disabled={f.title.length < 3} onClick={() => run(async () => { const r = await post(`/businesses/${id}/campaigns`, { packageId: pkg.id, title: f.title, body: f.body || undefined, productId: f.productId || undefined, startsAt: new Date(f.startsAt).toISOString() }); router.push(`/business/${id}/pay/${r.paymentReference}`); })}>Continue to payment</Button>
        </div>
      </Modal>
    </>
  );
}
