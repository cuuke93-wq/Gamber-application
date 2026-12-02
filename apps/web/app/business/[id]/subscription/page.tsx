'use client';
import { useRouter } from 'next/navigation';
import { useBusiness } from '@/components/role-shells';
import { Badge, Button, Card, Loading, PageHeader, Table } from '@/components/ui';
import { post } from '@/lib/api';
import { date, money } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function Subscription() {
  const { id, business } = useBusiness();
  const { data, reload } = useApi(`/businesses/${id}/subscription`);
  const router = useRouter();
  const { busy, run } = useAction();
  if (!data || !business) return <Loading />;
  const current = data.current?.plan?.code;
  return (
    <>
      <PageHeader title="Subscription" subtitle={current ? `Current plan: ${data.current.plan.name} · renews ${date(data.current.s.periodEnd)}` : 'No active plan'} />
      <div className="grid gap-5 md:grid-cols-3">
        {data.plans.map((p: any) => (
          <div key={p.id} className={`card flex flex-col p-6 ${current === p.code ? 'ring-2 ring-hide' : ''}`}>
            <div className="flex items-center justify-between"><h3 className="font-display text-xl font-bold">{p.name}</h3>{current === p.code && <Badge status="active">Current</Badge>}</div>
            <div className="mt-2 font-display text-3xl font-bold">{p.prices[data.currency] ? money(p.prices[data.currency], data.currency) : 'Free'}<span className="text-sm font-normal text-ink/60"> / month</span></div>
            <ul className="mt-4 flex-1 space-y-1.5 text-sm">{p.features.map((f: string) => <li key={f}>✓ {f}</li>)}</ul>
            {current !== p.code && <Button className="mt-5" busy={busy} disabled={business.role !== 'owner'} onClick={() => run(async () => { const r = await post(`/businesses/${id}/subscription`, { planCode: p.code }); if (r.paymentReference) router.push(`/business/${id}/pay/${r.paymentReference}`); else reload(); })}>{p.prices[data.currency] ? 'Upgrade & pay' : 'Switch'}</Button>}
          </div>
        ))}
      </div>
      <Card title="History" className="mt-6" pad={false}><div className="p-2"><Table rows={data.history} columns={[
        { key: 'p', label: 'Plan', render: (h: any) => h.plan.name }, { key: 'pr', label: 'Price', render: (h: any) => money(h.s.priceMinor, h.s.currency) },
        { key: 'per', label: 'Period', render: (h: any) => h.s.periodStart ? `${date(h.s.periodStart)} – ${date(h.s.periodEnd)}` : '—' },
        { key: 's', label: 'Status', render: (h: any) => <Badge status={h.s.status} /> },
        { key: 'a', label: '', render: (h: any) => h.paymentReference ? <a className="link text-sm" href={`/business/${id}/pay/${h.paymentReference}`}>Pay</a> : null },
      ]} /></div></Card>
    </>
  );
}
