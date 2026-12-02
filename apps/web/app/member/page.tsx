'use client';
import Link from 'next/link';
import { MembershipCard } from '@/components/brand';
import { Badge, Card, Empty, Notice, PageHeader, Progress, Stat, Table } from '@/components/ui';
import { privateFileUrl } from '@/lib/api';
import { date, dateTime, humanize, money, usd } from '@/lib/format';
import { useApi, useAuth } from '@/lib/hooks';

const STATUS_TEXT: Record<string, string> = {
  draft: 'Complete your membership application to unlock discounts.',
  submitted: 'Your application was submitted.',
  pending_review: 'Your application is being reviewed by our verification team.',
  info_required: 'We need more information to verify your application.',
  rejected: 'Your application was not approved.',
  suspended: 'Your membership is suspended. Please contact support.',
};

export default function MemberDashboard() {
  const { me } = useAuth();
  const approved = me?.member?.applicationStatus === 'approved';
  const card = useApi(approved ? '/members/card' : null);
  const vip = useApi(approved ? '/membership/vip-progress' : null);
  const tx = useApi(approved ? '/payments?pageSize=5' : null);
  const appts = useApi(approved ? '/appointments' : null);
  const status = me?.member?.applicationStatus ?? 'draft';

  if (!approved) {
    return (
      <>
        <PageHeader title={`Welcome, ${me?.fullName.split(' ')[0]}`} subtitle="Your GAMBER membership" />
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div><Badge status={status} /><p className="mt-2 text-lg">{STATUS_TEXT[status]}</p>{me?.member?.reviewNote && <p className="mt-1 text-sm text-ink/70">Reviewer note: {me.member.reviewNote}</p>}</div>
            {['draft', 'info_required'].includes(status) && <Link href="/member/application" className="btn-primary">Continue application</Link>}
            {['pending_review', 'submitted'].includes(status) && <Link href="/member/application" className="btn-secondary">View application</Link>}
          </div>
          <div className="mt-6 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold">
            {['Draft', 'Submitted', 'Pending review', 'More info', 'Approved'].map((s, i) => {
              const order = ['draft', 'submitted', 'pending_review', 'info_required', 'approved'];
              const done = order.indexOf(status) >= i;
              return <div key={s} className={`col-span-1 rounded-lg py-2 ${i === 4 ? 'col-span-3' : ''} ${done ? 'bg-hide text-chalk' : 'bg-chalk-200 text-ink/50 dark:bg-white/10'}`}>{s}</div>;
            })}
          </div>
        </Card>
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <Link href="/market" className="card p-5 hover:ring-acacia"><div className="text-2xl">🛍</div><div className="mt-2 font-semibold">Browse the marketplace</div><div className="text-sm text-ink/60">See member prices once approved.</div></Link>
          <Link href="/hospitals" className="card p-5 hover:ring-acacia"><div className="text-2xl">✚</div><div className="mt-2 font-semibold">Hospitals</div></Link>
          <Link href="/hotels" className="card p-5 hover:ring-acacia"><div className="text-2xl">🛏</div><div className="mt-2 font-semibold">Hotels</div></Link>
        </div>
      </>
    );
  }

  const v = vip.data;
  const upcoming = (appts.data ?? []).filter((a: any) => a.a.status === 'confirmed').slice(0, 3);
  return (
    <>
      <PageHeader title={`Hello, ${me?.fullName.split(' ')[0]}`} subtitle={<>Member ID <span className="font-mono">{me?.member?.memberNumber}</span></>} action={<Link href="/member/scan" className="btn-primary">⌗ Scan &amp; pay</Link>} />
      {!me?.hasPin && <div className="mb-5"><Notice tone="warning">Set a payment PIN before your first payment. <Link href="/settings" className="link">Set PIN →</Link></Notice></div>}
      <div className="grid gap-6 lg:grid-cols-[440px_1fr]">
        <div className="space-y-4">
          {card.data && <Link href="/member/card"><MembershipCard card={{ ...card.data, photoUrl: privateFileUrl(card.data.photoFileId), qrSvg: card.data.qr.svg }} /></Link>}
          {v && (
            <Card title={v.level === 'vip' ? 'VIP status' : 'Road to VIP'} action={<Link href="/member/vip" className="link text-sm">Details</Link>}>
              {v.level === 'vip' ? <p className="text-sm">You are a VIP member{v.expiresAt ? ` until ${date(v.expiresAt)}` : ''}. Enjoy 10% off eligible categories.</p> : (
                <>
                  <div className="flex justify-between text-sm"><span>{usd(v.qualifyingUsdMinor)} of {usd(v.thresholdUsdMinor)}</span><b>{v.percent}%</b></div>
                  <div className="mt-2"><Progress value={v.percent} tone="gold" /></div>
                  <p className="mt-2 text-sm text-ink/65">{usd(v.remainingUsdMinor)} more in {v.period} to qualify for VIP.</p>
                </>
              )}
            </Card>
          )}
        </div>
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Level" value={humanize(me?.member?.level)} tone={me?.member?.level === 'vip' ? 'dark' : 'brown'} />
            <Stat label="Total saved" value={tx.data?.savings?.map((s: any) => money(s.s, s.c)).join(' · ') || '—'} />
            <Stat label="Transactions" value={tx.data?.total ?? '—'} />
            <Stat label="Appointments" value={upcoming.length} hint="upcoming" />
          </div>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
            {[['🛍', 'Shop', '/market'], ['🛒', 'Cart', '/member/cart'], ['🧾', 'Receipts', '/member/receipts'], ['✚', 'Doctors', '/hospitals'], ['🛏', 'Hotels', '/hotels'], ['?', 'Support', '/member/support']].map(([i, l, h]) => (
              <Link key={h} href={h} className="card flex flex-col items-center gap-1 p-3 text-sm font-semibold hover:ring-acacia"><span className="text-2xl">{i}</span>{l}</Link>
            ))}
          </div>
          <Card title="Recent transactions" action={<Link href="/member/transactions" className="link text-sm">All</Link>} pad={false}>
            <div className="px-2 pb-2">
              <Table rows={tx.data?.items} empty="No transactions yet" columns={[
                { key: 'b', label: 'Where', render: (r: any) => <><div className="font-medium">{r.business ?? 'GAMBER'}</div><div className="text-xs text-ink/50">{dateTime(r.createdAt)}</div></> },
                { key: 'f', label: 'Paid', render: (r: any) => <><div className="font-semibold">{money(r.finalMinor, r.currency)}</div>{r.discountMinor > 0 && <div className="text-xs text-success">saved {money(r.discountMinor, r.currency)}</div>}</> },
                { key: 's', label: 'Status', render: (r: any) => <Badge status={r.status} /> },
              ]} />
            </div>
          </Card>
          {upcoming.length > 0 && (
            <Card title="Upcoming appointments">
              {upcoming.map((a: any) => <Link key={a.a.id} href={`/member/appointments/${a.a.id}`} className="flex items-center justify-between border-b border-chalk-200 py-2 last:border-0"><span><b>{a.doctor}</b> · {a.hospital}</span><span className="text-sm">{date(a.a.appointmentDate)} {a.a.slotTime} · <b>{a.queueCode}</b></span></Link>)}
            </Card>
          )}
          {!upcoming.length && !tx.data?.items?.length && <Empty title="Start saving" action={<Link href="/market" className="btn-primary">Go shopping</Link>}>Scan a QR code in store or shop online to get your member discount.</Empty>}
        </div>
      </div>
    </>
  );
}
