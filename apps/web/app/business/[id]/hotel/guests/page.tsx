'use client';
import { useBusiness } from '@/components/role-shells';
import { Badge, Card, PageHeader, Table } from '@/components/ui';
import { date } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Guests() {
  const { id } = useBusiness();
  const { data } = useApi(`/businesses/${id}/guests`);
  return (
    <>
      <PageHeader title="Guest management" />
      <Card pad={false}><div className="p-2"><Table rows={data} empty="No guests yet" columns={[
        { key: 'g', label: 'Guest', render: (g: any) => <>{g.guest_name}<div className="text-xs text-ink/50">{g.guest_phone}</div></> },
        { key: 'm', label: 'Member', render: (g: any) => <>{g.member_number} {g.level && <Badge status={g.level} />}</> },
        { key: 's', label: 'Stays', render: (g: any) => g.stays },
        { key: 'n', label: 'Nights', render: (g: any) => g.nights ?? 0 },
        { key: 'l', label: 'Last stay', render: (g: any) => date(g.last_stay) },
        { key: 'h', label: '', render: (g: any) => g.in_house ? <Badge status="checked_in">In house</Badge> : null },
      ]} /></div></Card>
    </>
  );
}
