'use client';
import Link from 'next/link';
import { LogoMark } from './brand';
import { fileUrl } from '@/lib/api';
import { money, pct } from '@/lib/format';

export function BusinessCard({ b }: { b: any }) {
  const href = b.kind === 'hospital' ? `/hospitals/${b.id}` : b.kind === 'hotel' ? `/hotels/${b.id}` : `/market/b/${b.slug}`;
  return (
    <Link href={href} className="card group overflow-hidden transition hover:-translate-y-0.5">
      <div className="flex h-28 items-center justify-center bg-chalk-200 dark:bg-white/5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {b.coverFileId ? <img src={fileUrl(b.coverFileId)!} alt="" className="h-full w-full object-cover" /> : <LogoMark size={56} />}
      </div>
      <div className="p-4">
        <div className="flex items-start justify-between gap-2"><div className="font-display font-bold leading-tight">{b.name}</div>{b.vipBps > 0 && <span className="whitespace-nowrap rounded-full bg-acacia/20 px-2 py-0.5 text-xs font-bold text-hide dark:text-acacia">VIP {pct(b.vipBps)}</span>}</div>
        <div className="mt-1 text-sm text-ink/60 dark:text-chalk/60">{b.category} · {b.city}{b.distanceKm != null ? ` · ${b.distanceKm} km` : ''}</div>
        <div className="mt-2 text-xs font-semibold text-success">Members save {pct(b.standardBps)}{b.ratingCount ? ` · ★ ${Number(b.ratingAvg).toFixed(1)}` : ''}</div>
      </div>
    </Link>
  );
}

/** Product tile showing original price, Standard/VIP discounts and the viewer's own member price. */
export function ProductCard({ p, onAdd, busy }: { p: any; onAdd?: () => void; busy?: boolean }) {
  const pr = p.pricing;
  const member = pr.memberPriceMinor;
  return (
    <div className="card flex flex-col overflow-hidden">
      <Link href={`/market/products/${p.id}`} className="flex h-36 items-center justify-center bg-chalk-200/70 dark:bg-white/5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {p.images?.[0] ? <img src={fileUrl(p.images[0])!} alt={p.name} className="h-full w-full object-cover" /> : <LogoMark size={52} />}
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <Link href={`/market/products/${p.id}`} className="font-semibold leading-snug hover:text-hide">{p.name}</Link>
        <Link href={`/market/b/${p.business.slug}`} className="mt-0.5 text-xs text-ink/55 hover:underline dark:text-chalk/55">{p.business.name} · {p.business.city}</Link>
        <div className="mt-3 flex items-baseline gap-2">
          {member != null ? (
            <><span className="font-display text-xl font-bold text-hide dark:text-acacia">{money(member, p.currency)}</span>{member < pr.priceMinor && <span className="text-sm text-ink/45 line-through dark:text-chalk/45">{money(pr.priceMinor, p.currency)}</span>}</>
          ) : <span className="font-display text-xl font-bold">{money(pr.priceMinor, p.currency)}</span>}
        </div>
        <div className="mt-1 text-xs text-ink/60 dark:text-chalk/60">Standard −{pct(pr.standardBps)} · <span className="font-semibold text-hide dark:text-acacia">VIP −{pct(pr.vipBps)}</span></div>
        <div className="mt-auto flex items-center justify-between pt-3">
          <span className={`text-xs font-semibold ${p.available ? 'text-success' : 'text-danger'}`}>{p.available ? `${p.stock} in stock` : 'Out of stock'}</span>
          {onAdd && <button onClick={onAdd} disabled={!p.available || busy} className="btn-primary px-3 py-1.5 text-sm">Add</button>}
        </div>
      </div>
    </div>
  );
}
