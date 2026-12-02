'use client';
import { Badge, Button, Card, Loading, Notice, PageHeader, Stat, Table } from '@/components/ui';
import { post } from '@/lib/api';
import { dateTime, usd } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function VipAdmin() {
  const { data, reload } = useApi('/admin/vip');
  const { busy, run } = useAction();
  if (!data) return <Loading />;
  const n = (level: string) => data.counts.filter((c: any) => c.level === level && c.status === 'active').reduce((a: number, c: any) => a + c.n, 0);
  return (
    <>
      <PageHeader title="VIP management" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Active VIP members" value={n('vip')} tone="dark" /><Stat label="Active Standard" value={n('standard')} />
        <Stat label="Monthly threshold" value={usd(data.settings.vip_threshold_usd_minor)} /><Stat label="Policy" value={data.settings.vip_approval_policy} hint={`validity: ${data.settings.vip_validity_policy}`} />
      </div>
      <div className="my-4"><Notice>Change the threshold, approval policy (automatic / manual) and validity (permanent / annual / monthly re-qualification) in System settings.</Notice></div>
      <Card title="Qualifications" pad={false}><div className="p-2"><Table rows={data.qualifications} empty="No members have qualified yet" columns={[
        { key: 'm', label: 'Member', render: (r: any) => <>{r.name}<div className="font-mono text-xs text-ink/50">{r.memberNumber}</div></> },
        { key: 'p', label: 'Month', render: (r: any) => r.q.period }, { key: 's', label: 'Qualifying spend', render: (r: any) => usd(r.q.qualifyingUsdMinor) },
        { key: 'l', label: 'Current level', render: (r: any) => <Badge status={r.level} /> }, { key: 'st', label: 'Result', render: (r: any) => <Badge status={r.q.status} /> },
        { key: 'd', label: 'Date', render: (r: any) => dateTime(r.q.createdAt) },
        { key: 'a', label: '', render: (r: any) => r.q.status === 'eligible' ? <div className="flex gap-1"><Button className="px-2 py-1 text-xs" busy={busy} onClick={() => run(async () => { await post(`/admin/vip/${r.q.id}/decision`, { decision: 'approve' }); reload(); }, 'Upgraded to VIP')}>Approve</Button><Button variant="secondary" className="px-2 py-1 text-xs" busy={busy} onClick={() => { const note = prompt('Reason'); if (note) run(async () => { await post(`/admin/vip/${r.q.id}/decision`, { decision: 'reject', note }); reload(); }); }}>Reject</Button></div> : null },
      ]} /></div></Card>
    </>
  );
}
