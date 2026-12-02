'use client';
import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SmartShell } from '@/components/smart-shell';
import { ProductCard } from '@/components/cards';
import { LogoMark } from '@/components/brand';
import { Button, Card, ErrorBox, Field, Input, Loading, Modal, Notice, Tabs, Textarea } from '@/components/ui';
import { fileUrl, post } from '@/lib/api';
import { dateTime, money, pct } from '@/lib/format';
import { useAction, useApi, useAuth } from '@/lib/hooks';

export default function BusinessProfile({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { data: b, error, reload } = useApi(`/market/businesses/${slug}`);
  const { me } = useAuth();
  const router = useRouter();
  const { busy, run } = useAction();
  const [tab, setTab] = useState<'products' | 'services' | 'reviews' | 'about'>('products');
  const [booking, setBooking] = useState<any>(null);
  const [when, setWhen] = useState('');
  const [note, setNote] = useState('');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  if (error) return <SmartShell><ErrorBox error={error} /></SmartShell>;
  if (!b) return <SmartShell><Loading /></SmartShell>;
  const needLogin = () => !me && (router.push(`/login?next=/market/b/${slug}`), true);

  return (
    <SmartShell>
      <div className="card overflow-hidden">
        <div className="h-40 bg-hide sm:h-52" style={b.coverFileId ? { backgroundImage: `url(${fileUrl(b.coverFileId)})`, backgroundSize: 'cover', backgroundPosition: 'center' } : { background: 'linear-gradient(135deg,#6B3A1E,#2a1d15)' }} />
        <div className="flex flex-wrap items-end gap-4 px-5 pb-5">
          <div className="-mt-10 rounded-2xl bg-white p-2 shadow ring-1 ring-black/5 dark:bg-ink-800">{b.logoFileId ? <img src={fileUrl(b.logoFileId)!} alt="" className="h-20 w-20 rounded-xl object-cover" /> : <LogoMark size={80} />}</div>
          <div className="min-w-0 flex-1 pt-3">
            <h1 className="font-display text-2xl font-bold sm:text-3xl">{b.name}</h1>
            <div className="text-sm text-ink/60 dark:text-chalk/60">{b.category.name} · {b.district ? `${b.district}, ` : ''}{b.city}, {b.country}{b.ratingCount ? ` · ★ ${b.ratingAvg.toFixed(1)} (${b.ratingCount})` : ''}</div>
          </div>
          <div className="flex gap-2">
            <span className="rounded-full bg-hide/10 px-3 py-1 text-sm font-bold text-hide dark:text-acacia">Standard −{pct(b.discounts.standardBps)}</span>
            <span className="rounded-full bg-acacia/25 px-3 py-1 text-sm font-bold text-hide dark:text-acacia">VIP −{pct(b.discounts.vipBps)}</span>
          </div>
        </div>
      </div>
      {b.vipPrivileges && <div className="mt-4"><Notice>★ VIP privileges: {b.vipPrivileges}</Notice></div>}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
        <div>
          <Tabs value={tab} onChange={setTab} tabs={[{ value: 'products', label: 'Products', count: b.products.length }, { value: 'services', label: 'Services', count: b.services.length }, { value: 'reviews', label: 'Reviews', count: b.reviews.length }, { value: 'about', label: 'About' }]} />
          {tab === 'products' && (b.products.length ? <div className="grid grid-cols-2 gap-4 md:grid-cols-3">{b.products.map((p: any) => <ProductCard key={p.id} p={p} busy={busy} onAdd={() => !needLogin() && run(() => post('/cart', { productId: p.id, quantity: 1 }), 'Added to cart')} />)}</div> : <p className="text-ink/60">No products listed yet.</p>)}
          {tab === 'services' && (
            <div className="space-y-3">
              {b.services.map((s: any) => (
                <div key={s.id} className="card flex flex-wrap items-center gap-4 p-4">
                  <div className="min-w-0 flex-1"><div className="font-semibold">{s.name}</div><div className="text-sm text-ink/60 dark:text-chalk/60">{s.durationMinutes} min · {s.description}</div></div>
                  <div className="text-right"><div className="font-display font-bold">{money(s.pricing.memberPriceMinor ?? s.priceMinor, s.currency)}</div>{s.pricing.memberPriceMinor != null && s.pricing.memberPriceMinor < s.priceMinor && <div className="text-xs text-ink/45 line-through">{money(s.priceMinor, s.currency)}</div>}</div>
                  <Button variant="secondary" onClick={() => !needLogin() && setBooking(s)}>Book</Button>
                </div>
              ))}
              {!b.services.length && <p className="text-ink/60">No services listed.</p>}
            </div>
          )}
          {tab === 'reviews' && (
            <div className="space-y-3">
              {me?.accountType === 'member' && (
                <Card title="Write a review">
                  <div className="flex gap-1 text-2xl">{[1, 2, 3, 4, 5].map((n) => <button key={n} onClick={() => setRating(n)} className={n <= rating ? 'text-acacia' : 'text-ink/20'}>★</button>)}</div>
                  <Textarea className="mt-3" placeholder="How was your experience?" value={comment} onChange={(e) => setComment(e.target.value)} />
                  <Button className="mt-3" busy={busy} onClick={() => run(async () => { await post(`/market/businesses/${b.id}/reviews`, { rating, comment }); setComment(''); reload(); }, 'Thanks for your review')}>Submit</Button>
                </Card>
              )}
              {b.reviews.map((r: any) => <div key={r.id} className="card p-4"><div className="text-acacia">{'★'.repeat(r.rating)}<span className="text-ink/20">{'★'.repeat(5 - r.rating)}</span></div><p className="mt-1">{r.comment}</p><div className="mt-1 text-xs text-ink/50">{r.name} · {dateTime(r.createdAt)}</div></div>)}
            </div>
          )}
          {tab === 'about' && <Card><p className="whitespace-pre-line">{b.description}</p></Card>}
        </div>
        <aside className="space-y-4">
          <Card title="Location">
            <p className="text-sm">{b.address}</p>
            {b.lat && b.lng && (
              <>
                <iframe title="Map" className="mt-3 h-48 w-full rounded-xl" loading="lazy" src={`https://www.openstreetmap.org/export/embed.html?bbox=${b.lng - 0.01}%2C${b.lat - 0.007}%2C${b.lng + 0.01}%2C${b.lat + 0.007}&layer=mapnik&marker=${b.lat}%2C${b.lng}`} />
                <a href={b.directionsUrl} target="_blank" rel="noreferrer" className="btn-primary mt-3 w-full">Get directions</a>
              </>
            )}
          </Card>
          <Card title="Contact"><div className="space-y-1 text-sm"><div>{b.phone}</div><div>{b.email}</div><div>Prices in {b.currency}</div></div></Card>
          {me?.accountType === 'member' && <Button variant="secondary" className="w-full" onClick={() => router.push('/member/scan')}>Pay in store with QR</Button>}
        </aside>
      </div>
      <Modal open={!!booking} onClose={() => setBooking(null)} title={`Book ${booking?.name}`}>
        <div className="space-y-4">
          <Field label="Date & time"><Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
          <Field label="Note (optional)"><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <p className="text-sm text-ink/60">Pay at the venue by scanning the GAMBER QR code. Your discount applies automatically.</p>
          <Button busy={busy} className="w-full" disabled={!when} onClick={() => run(async () => { await post(`/market/services/${booking.id}/book`, { scheduledAt: new Date(when).toISOString(), note }); setBooking(null); }, 'Booking requested — the business will confirm')}>Request booking</Button>
        </div>
      </Modal>
    </SmartShell>
  );
}
