'use client';
import { useState } from 'react';
import { Button, Card, Input, PageHeader, Table, Tabs } from '@/components/ui';
import { dateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Audit() {
  const [tab, setTab] = useState<'audit' | 'files'>('audit');
  const [action, setAction] = useState('');
  const [entityId, setEntityId] = useState('');
  const [page, setPage] = useState(1);
  const { data } = useApi(tab === 'audit' ? `/admin/audit-logs?page=${page}&pageSize=50${action ? `&action=${action}` : ''}${entityId ? `&entityId=${entityId}` : ''}` : null);
  const files = useApi(tab === 'files' ? '/admin/file-access-logs' : null);
  return (
    <>
      <PageHeader title="Audit logs" subtitle="Append-only record of every business-critical action (enforced by the database)." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'audit', label: 'Actions' }, { value: 'files', label: 'Document access' }]} />
      {tab === 'audit' && <>
        <div className="mb-3 flex gap-2"><Input className="!w-64" placeholder="Action contains…" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} /><Input className="!w-80" placeholder="Entity ID" value={entityId} onChange={(e) => setEntityId(e.target.value)} /></div>
        <Card pad={false}><div className="p-2"><Table rows={data?.items} columns={[{ key: 'd', label: 'When', render: (l: any) => dateTime(l.createdAt) }, { key: 'actor', label: 'Actor', render: (l: any) => l.actor ?? 'system' }, { key: 'action', label: 'Action', render: (l: any) => <span className="font-mono text-xs">{l.action}</span> }, { key: 'e', label: 'Entity', render: (l: any) => <span className="text-xs">{l.entityType} {l.entityId?.slice(0, 8)}</span> }, { key: 'ip', label: 'IP' }, { key: 'data', label: 'Details', render: (l: any) => <code className="block max-w-md truncate text-[11px]">{l.data ? JSON.stringify(l.data) : ''}</code> }]} /></div></Card>
        {data && data.pages > 1 && <div className="mt-4 flex justify-center gap-3"><Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</Button><Button variant="secondary" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Older</Button></div>}
      </>}
      {tab === 'files' && <Card pad={false}><div className="p-2"><Table rows={files.data} columns={[{ key: 'd', label: 'When', render: (l: any) => dateTime(l.log.createdAt) }, { key: 'u', label: 'User', render: (l: any) => l.user ?? '—' }, { key: 'p', label: 'Document', render: (l: any) => l.purpose }, { key: 'a', label: 'Result', render: (l: any) => <span className={l.log.action === 'denied' ? 'font-bold text-danger' : ''}>{l.log.action}</span> }, { key: 'ip', label: 'IP', render: (l: any) => l.log.ip }]} /></div></Card>}
    </>
  );
}
