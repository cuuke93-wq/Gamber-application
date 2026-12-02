'use client';
import Link from 'next/link';
import { useState } from 'react';
import { PublicShell } from '@/components/shell';
import { LogoMark, MembershipCard } from '@/components/brand';
import { BusinessCard, ProductCard } from '@/components/cards';
import { Steps, Testimonials } from '@/components/marketing';
import { post } from '@/lib/api';
import { useRouter } from 'next/navigation';
import { useAction, useApi, useAuth } from '@/lib/hooks';

const CATEGORY_ICON: Record<string, string> = { basket: '🧺', cart: '🛒', sparkles: '✨', pill: '💊', phone: '📱', shirt: '👕', utensils: '🍽', coffee: '☕', bed: '🛏', hospital: '🏥', stethoscope: '🩺', dumbbell: '🏋', briefcase: '💼' };

export default function Home() {
  const geo = useApi('/geo');
  const [cityId, setCityId] = useState('');
  const home = useApi(`/market/home${cityId ? `?cityId=${cityId}` : ''}`);
  const hospitals = useApi(`/market/businesses?kind=hospital&pageSize=3${cityId ? `&cityId=${cityId}` : ''}`);
  const hotels = useApi(`/market/businesses?kind=hotel&pageSize=3${cityId ? `&cityId=${cityId}` : ''}`);
  const products = useApi(`/market/products?pageSize=8&inStock=true${cityId ? `&cityId=${cityId}` : ''}`);
  const { me } = useAuth();
  const router = useRouter();
  const { busy, run } = useAction();
  const add = (productId: string) => {
    if (!me) return router.push('/login?next=/market');
    if (me.accountType !== 'member') return router.push('/market');
    run(() => post('/cart', { productId, quantity: 1 }), 'Added to cart');
  };

  return (
    <PublicShell>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-14 md:grid-cols-2 md:py-24">
          <div className="animate-rise">
            <div className="label">Garowe · Mogadishu · Nairobi</div>
            <h1 className="mt-3 font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">Shop. Save.<br />Enjoy <span className="text-hide dark:text-acacia">membership</span>.</h1>
            <p className="mt-5 max-w-xl text-lg text-ink/70 dark:text-chalk/70">GAMBER connects verified members with trusted shops, pharmacies, restaurants, hospitals and hotels. Scan, pay and save up to 10% — every time.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/register" className="btn-primary px-6 py-3 text-base">Join GAMBER — free</Link>
              <Link href="/market" className="btn-secondary px-6 py-3 text-base">Explore the marketplace</Link>
            </div>
            <div className="mt-6 flex items-center gap-3 text-sm text-ink/60 dark:text-chalk/60"><span className="h-0.5 w-10 bg-acacia" /> Built to stand.</div>
          </div>
          <div className="relative flex justify-center">
            <div className="absolute -right-10 -top-10 h-80 w-80 rounded-full border-[46px] border-acacia/25" />
            <div className="relative w-full max-w-md -rotate-3 space-y-[-120px]">
              <div className="rotate-6 opacity-95"><MembershipCard card={{ fullName: 'Your name here', memberNumber: 'GXXX-0000', level: 'standard', status: 'active' }} showQr={false} /></div>
              <MembershipCard card={{ fullName: 'Your name here', memberNumber: 'GXXX-0000', level: 'vip', status: 'active' }} showQr={false} />
            </div>
          </div>
        </div>
      </section>

      {/* Membership comparison */}
      <section className="mx-auto max-w-7xl px-4 py-10">
        <div className="label">Membership</div>
        <h2 className="mt-2 font-display text-3xl font-bold">Two levels. Real value.</h2>
        <div className="mt-6 grid gap-5 md:grid-cols-2">
          <div className="card p-6">
            <div className="flex items-center justify-between"><h3 className="font-display text-2xl font-bold">Standard</h3><span className="rounded-full bg-hide px-3 py-1 text-sm font-bold text-chalk">Free</span></div>
            <ul className="mt-4 space-y-2 text-ink/80 dark:text-chalk/80">
              {['5% off eligible products & services', 'Access to every participating business', 'Scan-to-pay QR payments & digital receipts', 'Hospital appointments & hotel bookings', 'Member promotions and notifications'].map((x) => <li key={x} className="flex gap-2"><span className="text-acacia">●</span>{x}</li>)}
            </ul>
          </div>
          <div className="rounded-2xl p-6 text-chalk shadow-lg" style={{ background: 'linear-gradient(135deg,#1F1A16,#5a3018)' }}>
            <div className="flex items-center justify-between"><h3 className="font-display text-2xl font-bold">VIP</h3><span className="rounded-full bg-ink px-3 py-1 text-sm font-bold text-acacia ring-1 ring-acacia/50">$300 / month qualifies</span></div>
            <ul className="mt-4 space-y-2 text-chalk/85">
              {['10% off groceries, supermarkets, coffee, cosmetics, pharmacies & restaurants', 'VIP privileges at participating hotels and hospitals', 'VIP-only promotions', 'Buy Now Pay Later credit (separate approval)', 'Priority customer support & VIP card'].map((x) => <li key={x} className="flex gap-2"><span className="text-acacia">★</span>{x}</li>)}
            </ul>
          </div>
        </div>
      </section>

      <div className="mx-auto flex max-w-7xl flex-wrap gap-3 px-4"><Link href="/membership/standard" className="link">Standard membership →</Link><Link href="/membership/vip" className="link">VIP membership →</Link><Link href="/membership" className="link">Compare benefits →</Link></div>

      {/* How it works for members */}
      <section className="mx-auto max-w-7xl px-4 py-12">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><div className="label">How it works</div><h2 className="mt-2 font-display text-3xl font-bold">Join once. Save everywhere.</h2></div><Link href="/how-it-works" className="link text-sm">Full guide →</Link></div>
        <div className="mt-6"><Steps items={[['Register', 'Create your account with your phone and email.'], ['Get verified', 'Submit your ID and details. Our team approves your membership.'], ['Get your card', 'Your digital card and Member ID appear in the app.'], ['Shop & save', 'Scan to pay or order online. 5% off — 10% when you reach VIP.']]} /></div>
      </section>

      {/* Launch cities */}
      <section className="mx-auto max-w-7xl px-4 py-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-2 font-semibold">Browse by city:</span>
          <button onClick={() => setCityId('')} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${!cityId ? 'bg-hide text-chalk' : 'bg-white ring-1 ring-chalk-200 dark:bg-ink-800'}`}>All cities</button>
          {geo.data?.cities.map((c: any) => <button key={c.id} onClick={() => setCityId(c.id)} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${cityId === c.id ? 'bg-hide text-chalk' : 'bg-white ring-1 ring-chalk-200 dark:bg-ink-800'}`}>{c.name}</button>)}
        </div>
      </section>

      {/* Categories */}
      <section className="mx-auto max-w-7xl px-4 py-6">
        <h2 className="font-display text-2xl font-bold">Shopping categories</h2>
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {geo.data?.categories.map((c: any) => (
            <Link key={c.id} href={c.kind === 'hospital' ? '/hospitals' : c.kind === 'hotel' ? '/hotels' : `/market?categoryId=${c.id}${cityId ? `&cityId=${cityId}` : ''}`} className="card flex flex-col items-center gap-2 p-4 text-center transition hover:-translate-y-0.5 hover:ring-acacia">
              <span className="text-3xl">{CATEGORY_ICON[c.icon] ?? '◆'}</span><span className="text-sm font-semibold">{c.name}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Sponsored + featured */}
      {home.data?.sponsored?.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-6">
          <div className="grid gap-4 md:grid-cols-2">
            {home.data.sponsored.map((a: any) => (
              <Link key={a.id} href={`/market/b/${a.business.slug}`} className="relative overflow-hidden rounded-2xl bg-hide p-6 text-chalk">
                <span className="absolute right-4 top-4 rounded-full bg-ink/40 px-2 py-0.5 text-[11px] font-bold uppercase tracking-widest">Sponsored</span>
                <div className="text-sm text-acacia">{a.business.name}</div>
                <div className="mt-1 font-display text-2xl font-bold">{a.title}</div>
                {a.body && <p className="mt-1 text-chalk/80">{a.body}</p>}
              </Link>
            ))}
          </div>
        </section>
      )}
      <section className="mx-auto max-w-7xl px-4 py-6">
        <div className="flex items-end justify-between"><h2 className="font-display text-2xl font-bold">Featured businesses</h2><Link href="/market" className="link text-sm">See all →</Link></div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {home.data?.featured?.filter((b: any) => !['hospital', 'hotel'].includes(b.kind)).slice(0, 4).map((b: any) => <BusinessCard key={b.id} b={b} />)}
        </div>
      </section>

      {/* Featured products & offers */}
      <section className="mx-auto max-w-7xl px-4 py-6">
        <div className="flex items-end justify-between"><div><h2 className="font-display text-2xl font-bold">Featured products &amp; offers</h2><p className="mt-1 text-sm text-ink/60 dark:text-chalk/60">Original price, member discount and final price — calculated by GAMBER.</p></div><Link href="/market" className="link text-sm">Shop all →</Link></div>
        {products.data && !products.data.items.length ? <p className="mt-4 text-sm text-ink/60 dark:text-chalk/60">Products from participating businesses will appear here.</p> : (
          <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">{products.data?.items.map((p: any) => <ProductCard key={p.id} p={p} onAdd={() => add(p.id)} busy={busy} />)}</div>
        )}
      </section>

      <section className="mx-auto grid max-w-7xl gap-8 px-4 py-8 md:grid-cols-2">
        <div>
          <div className="flex items-end justify-between"><h2 className="font-display text-2xl font-bold">Hospitals &amp; clinics</h2><Link href="/hospitals" className="link text-sm">All →</Link></div>
          <p className="mt-1 text-sm text-ink/60 dark:text-chalk/60">Book doctors online. Get a queue number instantly.</p>
          <div className="mt-4 space-y-3">{hospitals.data?.items.map((b: any) => <BusinessRow key={b.id} b={b} href={`/hospitals/${b.id}`} />)}</div>
        </div>
        <div>
          <div className="flex items-end justify-between"><h2 className="font-display text-2xl font-bold">Hotels</h2><Link href="/hotels" className="link text-sm">All →</Link></div>
          <p className="mt-1 text-sm text-ink/60 dark:text-chalk/60">Member rates and VIP privileges.</p>
          <div className="mt-4 space-y-3">{hotels.data?.items.map((b: any) => <BusinessRow key={b.id} b={b} href={`/hotels/${b.id}`} />)}</div>
        </div>
      </section>

      {/* How QR payments work */}
      <section className="mx-auto max-w-7xl px-4 py-12">
        <div className="rounded-3xl bg-ink p-8 text-chalk md:p-12">
          <div className="label !text-acacia">Scan to pay</div>
          <h2 className="mt-2 font-display text-3xl font-bold">How GAMBER QR payments work</h2>
          <div className="mt-8 grid gap-6 md:grid-cols-4">
            {[['1', 'Scan', 'Scan the GAMBER QR at the till. The app verifies the business.'], ['2', 'Review', 'See the amount, your member discount and the final price.'], ['3', 'Authorise', 'Choose EVC Plus, M-Pesa, eDahab, card… and confirm with your PIN.'], ['4', 'Done', 'Payment is verified with the provider. You get a digital receipt.']].map(([n, t, d]) => (
              <div key={n}><div className="flex h-10 w-10 items-center justify-center rounded-full bg-acacia font-display font-bold text-ink">{n}</div><div className="mt-3 font-display text-lg font-bold">{t}</div><p className="mt-1 text-sm text-chalk/70">{d}</p></div>
            ))}
          </div>
        </div>
      </section>

      {/* Available cities and countries */}
      <section className="mx-auto max-w-7xl px-4 py-8">
        <div className="label">Where we are</div>
        <h2 className="mt-2 font-display text-3xl font-bold">Available cities &amp; countries</h2>
        <p className="mt-1 text-ink/65 dark:text-chalk/65">One membership across every launch city. More cities and countries are coming.</p>
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {(home.data?.cities ?? []).map((c: any) => {
            const city = geo.data?.cities.find((x: any) => x.id === c.id);
            const country = geo.data?.countries.find((x: any) => x.id === city?.countryId);
            return (
              <Link key={c.id} href={`/businesses?cityId=${c.id}`} className="card group p-6 transition hover:-translate-y-0.5 hover:ring-acacia">
                <div className="text-sm font-semibold text-ink/55 dark:text-chalk/55">{country?.name ?? ''}</div>
                <div className="mt-1 font-display text-2xl font-bold">{c.name}</div>
                <div className="mt-3 text-sm"><span className="font-bold text-hide dark:text-acacia">{c.businesses}</span> verified businesses · {country?.defaultCurrency ?? ''}{country?.defaultCurrency && country.defaultCurrency !== 'USD' ? ' & USD' : ''}</div>
                <div className="mt-3 text-sm font-semibold text-hide group-hover:underline dark:text-acacia">Explore {c.name} →</div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Testimonials (demo) */}
      <section className="mx-auto max-w-7xl px-4 py-8">
        <div className="label">Members &amp; partners</div>
        <h2 className="mt-2 mb-4 font-display text-3xl font-bold">What people say</h2>
        <Testimonials />
      </section>

      {/* BNPL + business promo */}
      <section className="mx-auto grid max-w-7xl gap-5 px-4 py-4 md:grid-cols-2">
        <div className="card p-8">
          <div className="label">VIP Credit</div>
          <h3 className="mt-2 font-display text-2xl font-bold">Buy now, pay later — for VIPs</h3>
          <p className="mt-2 text-ink/70 dark:text-chalk/70">Approved VIP members can shop with a revolving credit limit (starting at $50). No interest, no fees — repay within 30 days and your limit is restored. Offered only where GAMBER holds the required authorisation.</p>
        </div>
        <div className="card p-8">
          <div className="label">For businesses</div>
          <h3 className="mt-2 font-display text-2xl font-bold">Bring GAMBER members to your door</h3>
          <p className="mt-2 text-ink/70 dark:text-chalk/70">Get a verified QR code, accept digital payments, publish products, manage staff and receive settlements with clear statements.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/business-registration" className="btn-primary">Register your business</Link>
            <Link href="/hospital-registration" className="btn-secondary">Hospitals</Link>
            <Link href="/hotel-registration" className="btn-secondary">Hotels</Link>
            <Link href="/partners" className="btn-ghost">Become a partner →</Link>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}

function BusinessRow({ b, href }: { b: any; href: string }) {
  return (
    <Link href={href} className="card flex items-center gap-4 p-4 transition hover:ring-acacia">
      <LogoMark size={44} />
      <div className="min-w-0 flex-1"><div className="font-display font-bold">{b.name}</div><div className="truncate text-sm text-ink/60 dark:text-chalk/60">{b.address}, {b.city}</div></div>
      {b.vipPrivileges && <span className="hidden rounded-full bg-acacia/20 px-2 py-0.5 text-xs font-bold text-hide sm:inline dark:text-acacia">VIP privileges</span>}
    </Link>
  );
}
