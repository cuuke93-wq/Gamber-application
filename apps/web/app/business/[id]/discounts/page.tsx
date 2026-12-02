'use client';
import { useBusiness } from '@/components/role-shells';
import { Badge, Card, Loading, Notice, PageHeader, Stat, Table } from '@/components/ui';
import { date, humanize, pct } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Discounts() {
  const { id } = useBusiness();
  const { data } = useApi(`/businesses/${id}/discounts`);
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader title="Membership discounts" subtitle="Approved GAMBER discounts that apply at your business." />
      <Notice>Membership discount rules are set by GAMBER and cannot be changed by businesses. Contact support to discuss your discount agreement.</Notice>
      <div className="my-5 grid grid-cols-2 gap-3 md:w-1/2"><Stat label="Standard members" value={pct(data.standardBps)} /><Stat label="VIP members" value={pct(data.vipBps)} tone="dark" /></div>
      <Card title="Rules that apply" pad={false}><div className="p-2"><Table rows={data.rules} columns={[
        { key: 'name', label: 'Rule' }, { key: 'k', label: 'Type', render: (r: any) => humanize(r.kind) }, { key: 'l', label: 'Level', render: (r: any) => <Badge status={r.membershipLevel}>{humanize(r.membershipLevel)}</Badge> },
        { key: 'p', label: 'Discount', render: (r: any) => pct(r.percentBps) }, { key: 'e', label: 'Valid', render: (r: any) => `${r.startsAt ? date(r.startsAt) : 'now'} → ${r.endsAt ? date(r.endsAt) : 'ongoing'}` },
        { key: 's', label: 'Status', render: (r: any) => <Badge status={r.status} /> },
      ]} /></div></Card>
    </>
  );
}
