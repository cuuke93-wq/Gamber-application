'use client';
import { useState } from 'react';
import { Badge, Button, Card, Field, Input, Notice, PageHeader, Select, Table, Textarea } from '@/components/ui';
import { post } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function NotificationsAdmin() {
  const geo = useApi('/geo');
  const deliveries = useApi('/admin/notifications/deliveries');
  const { busy, run } = useAction();
  const [f, setF] = useState({ audience: 'all_members', cityId: '', title: '', body: '', sms: false, email: false });
  return (
    <>
      <PageHeader title="Notifications" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Send a broadcast">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Audience"><Select value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })} options={[{ value: 'all_members', label: 'All members' }, { value: 'vip_members', label: 'VIP members' }, { value: 'standard_members', label: 'Standard members' }, { value: 'business_owners', label: 'Business owners' }]} /></Field>
              <Field label="City"><Select value={f.cityId} onChange={(e) => setF({ ...f, cityId: e.target.value })} placeholder="All cities" options={(geo.data?.cities ?? []).map((c: any) => ({ value: c.id, label: c.name }))} /></Field>
            </div>
            <Field label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <Field label="Message"><Textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
            <div className="flex gap-4 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={f.sms} onChange={(e) => setF({ ...f, sms: e.target.checked })} />Also SMS</label><label className="flex items-center gap-2"><input type="checkbox" checked={f.email} onChange={(e) => setF({ ...f, email: e.target.checked })} />Also email</label></div>
            <Button busy={busy} disabled={f.title.length < 3 || f.body.length < 3} onClick={() => run(async () => { const r = await post('/admin/notifications/broadcast', { ...f, cityId: f.cityId || undefined }); deliveries.reload(); return r; }, 'Broadcast sent')}>Send</Button>
          </div>
        </Card>
        <Card title="Email / SMS deliveries">
          <Notice>Without SMTP / SMS provider credentials, external messages are logged and marked “skipped”. In-app notifications always work.</Notice>
          <div className="mt-3"><Table rows={deliveries.data} empty="No deliveries yet" columns={[{ key: 'channel', label: 'Channel' }, { key: 'recipient', label: 'To' }, { key: 's', label: 'Status', render: (d: any) => <Badge status={d.status === 'sent' ? 'active' : d.status === 'failed' ? 'failed' : 'draft'}>{d.status}</Badge> }, { key: 'provider', label: 'Provider' }, { key: 'd', label: 'At', render: (d: any) => dateTime(d.createdAt) }]} /></div>
        </Card>
      </div>
    </>
  );
}
