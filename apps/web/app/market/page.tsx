'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { SmartShell } from '@/components/smart-shell';
import { BusinessCard, ProductCard } from '@/components/cards';
import { Button, Empty, Input, Loading, PageHeader, Select, Tabs } from '@/components/ui';
import { post } from '@/lib/api';
import { useAction, useApi, useAuth } from '@/lib/hooks';

function Market() {
  const params = useSearchParams();
  const router = useRouter();
  const { me } = useAuth();
  const { busy, run } = useAction();
  const geo = useApi('/geo');
  const [tab, setTab] = useState<'products' | 'businesses'>((params.get('tab') as any) ?? 'products');
  const [q, setQ] = useState(params.get('q') ?? '');
  const [categoryId, setCategoryId] = useState(params.get('categoryId') ?? '');
  const [cityId, setCityId] = useState(params.get('cityId') ?? '');
  const [minPrice, setMin] = useState('');
  const [maxPrice, setMax] = useState('');
  const [sort, setSort] = useState('newest');
  const [near, setNear] = useState<{ lat: number; lng: number } | null>(null);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');

  useEffect(() => {
    const s = new URLSearchParams({ page: String(page), pageSize: '24' });
    if (q) s.set('q', q);
    if (categoryId) s.set('categoryId', categoryId);
    if (cityId) s.set('cityId', cityId);
    if (tab === 'products') { if (minPrice) s.set('minPrice', minPrice); if (maxPrice) s.set('maxPrice', maxPrice); s.set('sort', sort); }
    if (tab === 'businesses' && near) { s.set('lat', String(near.lat)); s.set('lng', String(near.lng)); s.set('radiusKm', '50'); }
    const t = setTimeout(() => setQuery(s.toString()), 250);
    return () => clearTimeout(t);
  }, [q, categoryId, cityId, minPrice, maxPrice, sort, page, tab, near]);

  const list = useApi(query ? `/market/${tab}?${query}` : null, [tab]);
  const add = (productId: string) => {
    if (!me) return router.push('/login?next=/market');
    run(() => post('/cart', { productId, quantity: 1 }), 'Added to cart');
  };
  const locate = () => navigator.geolocation?.getCurrentPosition((p) => { setNear({ lat: p.coords.latitude, lng: p.coords.longitude }); setTab('businesses'); }, () => alert('Location permission is needed to find nearby businesses.'));

  return (
    <>
      <PageHeader title="Marketplace" subtitle="Verified businesses in Garowe, Mogadishu and Nairobi. Member prices are calculated for you." action={me?.accountType === 'member' && <Button variant="secondary" onClick={() => router.push('/member/cart')}>View cart</Button>} />
      <div className="card mb-5 grid gap-3 p-4 md:grid-cols-6">
        <Input className="md:col-span-2" placeholder="Search products or businesses…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <Select value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setPage(1); }} placeholder="All categories" options={(geo.data?.categories ?? []).filter((c: any) => !['hospital', 'hotel'].includes(c.kind)).map((c: any) => ({ value: c.id, label: c.name }))} />
        <Select value={cityId} onChange={(e) => { setCityId(e.target.value); setPage(1); }} placeholder="All cities" options={(geo.data?.cities ?? []).map((c: any) => ({ value: c.id, label: c.name }))} />
        {tab === 'products' ? (
          <>
            <div className="flex gap-2"><Input placeholder="Min" inputMode="decimal" value={minPrice} onChange={(e) => setMin(e.target.value)} /><Input placeholder="Max" inputMode="decimal" value={maxPrice} onChange={(e) => setMax(e.target.value)} /></div>
            <Select value={sort} onChange={(e) => setSort(e.target.value)} options={[{ value: 'newest', label: 'Newest' }, { value: 'price_asc', label: 'Price: low → high' }, { value: 'price_desc', label: 'Price: high → low' }, { value: 'name', label: 'Name' }]} />
          </>
        ) : (
          <Button variant={near ? 'primary' : 'secondary'} className="md:col-span-2" onClick={near ? () => setNear(null) : locate}>{near ? '📍 Showing nearby (clear)' : '📍 Find businesses near me'}</Button>
        )}
      </div>
      <Tabs value={tab} onChange={(v) => { setTab(v); setPage(1); }} tabs={[{ value: 'products', label: 'Products' }, { value: 'businesses', label: 'Businesses' }]} />
      {list.loading && !list.data ? <Loading /> : !list.data?.items.length ? <Empty title="No results">Try another search, category or city.</Empty> : (
        <>
          <div className={`grid gap-4 ${tab === 'products' ? 'grid-cols-2 md:grid-cols-3 xl:grid-cols-4' : 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'}`}>
            {tab === 'products' ? list.data.items.map((p: any) => <ProductCard key={p.id} p={p} onAdd={() => add(p.id)} busy={busy} />) : list.data.items.map((b: any) => <BusinessCard key={b.id} b={b} />)}
          </div>
          {list.data.pages > 1 && (
            <div className="mt-6 flex items-center justify-center gap-3">
              <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <span className="text-sm">Page {page} of {list.data.pages}</span>
              <Button variant="secondary" disabled={page >= list.data.pages} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          )}
        </>
      )}
    </>
  );
}

export default function MarketPage() {
  return <SmartShell><Suspense fallback={<Loading />}><Market /></Suspense></SmartShell>;
}
