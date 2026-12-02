'use client';
import { useState } from 'react';
import { BusinessCard } from './cards';
import { Empty, Loading, PageHeader, Select } from './ui';
import { useApi } from '@/lib/hooks';

export function Directory({ kind, title, subtitle }: { kind: 'hospital' | 'hotel'; title: string; subtitle: string }) {
  const geo = useApi('/geo');
  const [cityId, setCityId] = useState('');
  const list = useApi(`/market/businesses?kind=${kind}&pageSize=50${cityId ? `&cityId=${cityId}` : ''}`);
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} action={<Select value={cityId} onChange={(e) => setCityId(e.target.value)} placeholder="All cities" options={(geo.data?.cities ?? []).map((c: any) => ({ value: c.id, label: c.name }))} />} />
      {!list.data ? <Loading /> : !list.data.items.length ? <Empty title="None listed yet">Participating {kind}s will appear here.</Empty> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{list.data.items.map((b: any) => <BusinessCard key={b.id} b={b} />)}</div>
      )}
    </>
  );
}
