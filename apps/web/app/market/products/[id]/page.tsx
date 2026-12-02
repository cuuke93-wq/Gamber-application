'use client';
import Link from 'next/link';
import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SmartShell } from '@/components/smart-shell';
import { LogoMark } from '@/components/brand';
import { Button, ErrorBox, Input, Loading } from '@/components/ui';
import { fileUrl, post } from '@/lib/api';
import { money, pct } from '@/lib/format';
import { useAction, useApi, useAuth } from '@/lib/hooks';

export default function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: p, error } = useApi(`/market/products/${id}`);
  const { me } = useAuth();
  const router = useRouter();
  const { busy, run } = useAction();
  const [qty, setQty] = useState(1);
  const [img, setImg] = useState(0);
  if (error) return <SmartShell><ErrorBox error={error} /></SmartShell>;
  if (!p) return <SmartShell><Loading /></SmartShell>;
  const pr = p.pricing;
  const add = () => { if (!me) return router.push(`/login?next=/market/products/${id}`); run(() => post('/cart', { productId: id, quantity: qty }), 'Added to cart'); };
  return (
    <SmartShell>
      <Link href="/market" className="text-sm text-ink/60 hover:text-hide">← Marketplace</Link>
      <div className="mt-4 grid gap-8 md:grid-cols-2">
        <div>
          <div className="card flex aspect-square items-center justify-center overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p.images.length ? <img src={fileUrl(p.images[img])!} alt={p.name} className="h-full w-full object-cover" /> : <LogoMark size={120} />}
          </div>
          {p.images.length > 1 && <div className="mt-3 flex gap-2">{p.images.map((f: string, i: number) => <button key={f} onClick={() => setImg(i)} className={`h-16 w-16 overflow-hidden rounded-lg ring-2 ${i === img ? 'ring-hide' : 'ring-transparent'}`}><img src={fileUrl(f)!} alt="" className="h-full w-full object-cover" /></button>)}</div>}
        </div>
        <div>
          <Link href={`/market/b/${p.business.slug}`} className="label hover:underline">{p.business.name}</Link>
          <h1 className="mt-2 font-display text-3xl font-bold">{p.name}</h1>
          <p className="mt-1 text-sm text-ink/60 dark:text-chalk/60">{p.business.address}, {p.business.city}</p>
          <div className="card mt-6 p-5">
            <div className="grid grid-cols-3 gap-3 text-center">
              <div><div className="text-xs uppercase text-ink/50">Original</div><div className="font-display text-lg font-bold">{money(pr.priceMinor, p.currency)}</div></div>
              <div><div className="text-xs uppercase text-ink/50">Standard −{pct(pr.standardBps)}</div><div className="font-display text-lg font-bold">{money(pr.standardPriceMinor, p.currency)}</div></div>
              <div className="rounded-xl bg-acacia/15"><div className="text-xs uppercase text-hide dark:text-acacia">VIP −{pct(pr.vipBps)}</div><div className="font-display text-lg font-bold text-hide dark:text-acacia">{money(pr.vipPriceMinor, p.currency)}</div></div>
            </div>
            {pr.memberPriceMinor != null && <div className="mt-4 rounded-xl bg-success/10 p-3 text-center text-sm font-semibold text-success">Your {p.memberLevel?.toUpperCase()} price: {money(pr.memberPriceMinor, p.currency)} — you save {money(pr.priceMinor - pr.memberPriceMinor, p.currency)}</div>}
            {!me && <div className="mt-4 text-center text-sm"><Link href="/register" className="link">Join GAMBER</Link> to get member prices.</div>}
          </div>
          <p className="mt-6 whitespace-pre-line text-ink/80 dark:text-chalk/80">{p.description}</p>
          <div className={`mt-4 text-sm font-semibold ${p.available ? 'text-success' : 'text-danger'}`}>{p.available ? `${p.stock} available` : 'Currently unavailable'}</div>
          <div className="mt-4 flex gap-3">
            <Input type="number" min={1} max={Math.max(1, p.stock)} value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value)))} className="!w-24" />
            <Button busy={busy} disabled={!p.available} onClick={add} className="flex-1">Add to cart</Button>
          </div>
          <p className="mt-3 text-xs text-ink/55 dark:text-chalk/55">Final prices and discounts are confirmed by GAMBER at checkout.</p>
        </div>
      </div>
    </SmartShell>
  );
}
