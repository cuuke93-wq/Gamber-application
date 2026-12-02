'use client';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { PublicShell } from '@/components/shell';
import { BusinessCard } from '@/components/cards';
import { PageHero } from '@/components/marketing';
import { Button, Empty, ErrorBox, Input, Loading, Select } from '@/components/ui';
import { useApi } from '@/lib/hooks';

const KINDS = [['', 'All types'], ['retail', 'Shops & retail'], ['food', 'Food & drink'], ['service', 'Services'], ['hospital', 'Hospitals & clinics'], ['hotel', 'Hotels']];

/** Public directory of approved businesses — same /market/businesses API as the app. */
function Explore() {
  const params = useSearchParams();
  const geo = useApi('/geo');
  const [q, setQ] = useState(params.get('q') ?? '');
  const [countryId, setCountryId] = useState(params.get('countryId') ?? '');
  const [cityId, setCityId] = useState(params.get('cityId') ?? '');
  const [categoryId, setCategoryId] = useState(params.get('categoryId') ?? '');
  const [kind, setKind] = useState(params.get('kind') ?? '');
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState<string | null>(null);

  const cities = useMemo(() => (geo.data?.cities ?? []).filter((c: any) => !countryId || c.countryId === countryId), [geo.data, countryId]);
  const categories = useMemo(() => (geo.data?.categories ?? []).filter((c: any) => !kind || c.kind === kind), [geo.data, kind]);

  useEffect(() => {
    const s = new URLSearchParams({ page: String(page), pageSize: '24' });
    if (q) s.set('q', q);
    if (cityId) s.set('cityId', cityId);
    else if (countryId) s.set('countryId', countryId);
    if (categoryId) s.set('categoryId', categoryId);
    if (kind) s.set('kind', kind);
    const t = setTimeout(() => setQuery(s.toString()), 250);
    return () => clearTimeout(t);
  }, [q, countryId, cityId, categoryId, kind, page]);

  const list = useApi(query ? `/market/businesses?${query}` : null);
  const items = list.data?.items ?? [];
  const reset = () => { setQ(''); setCountryId(''); setCityId(''); setCategoryId(''); setKind(''); setPage(1); };

  return (
    <>
      <div className="card mb-6 grid gap-3 p-4 md:grid-cols-5" role="search">
        <Input aria-label="Search businesses" className="md:col-span-2" placeholder="Search by business name…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <Select aria-label="Country" value={countryId} onChange={(e) => { setCountryId(e.target.value); setCityId(''); setPage(1); }} placeholder="All countries" options={(geo.data?.countries ?? []).map((c: any) => ({ value: c.id, label: c.name }))} />
        <Select aria-label="City" value={cityId} onChange={(e) => { setCityId(e.target.value); setPage(1); }} placeholder="All cities" options={cities.map((c: any) => ({ value: c.id, label: c.name }))} />
        <Select aria-label="Business type" value={kind} onChange={(e) => { setKind(e.target.value); setCategoryId(''); setPage(1); }} options={KINDS.map(([value, label]) => ({ value, label }))} />
        <Select aria-label="Category" className="md:col-span-2" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setPage(1); }} placeholder="All categories" options={categories.map((c: any) => ({ value: c.id, label: c.name }))} />
        <div className="flex items-center gap-3 md:col-span-3 md:justify-end">
          {list.data && <span className="text-sm text-ink/60 dark:text-chalk/60">{list.data.total} businesses</span>}
          <Button variant="ghost" onClick={reset}>Clear filters</Button>
        </div>
      </div>
      {list.error ? <ErrorBox error={list.error} /> : !list.data ? <Loading /> : !items.length ? (
        <Empty title="No businesses match" action={<Button variant="secondary" onClick={reset}>Clear filters</Button>}>Try another city or category. New businesses join GAMBER every week.</Empty>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{items.map((b: any) => <BusinessCard key={b.id} b={b} />)}</div>
          {list.data.pages > 1 && (
            <div className="mt-6 flex items-center justify-center gap-3">
              <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Previous</Button>
              <span className="text-sm">Page {page} of {list.data.pages}</span>
              <Button variant="secondary" disabled={page >= list.data.pages} onClick={() => setPage(page + 1)}>Next →</Button>
            </div>
          )}
        </>
      )}
    </>
  );
}

export default function ExploreBusinessesPage() {
  return (
    <PublicShell>
      <PageHero eyebrow="Explore businesses" title="Verified businesses near you."
        lead="Every business on GAMBER is verified before it can sell. Search by country, city, category or name — member discounts are shown on every card."
        actions={<><Link href="/market" className="btn-primary px-6 py-3 text-base">Shop products</Link><Link href="/business-registration" className="btn-secondary px-6 py-3 text-base">List your business</Link></>} />
      <section className="mx-auto max-w-7xl px-4 pb-10"><Suspense fallback={<Loading />}><Explore /></Suspense></section>
    </PublicShell>
  );
}
