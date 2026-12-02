'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Textarea } from './ui';
import { api, post, privateFileUrl } from '@/lib/api';
import { dateTime, humanize } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export function SupportList({ base }: { base: string }) {
  const { data, reload } = useApi('/support/tickets');
  const { busy, run } = useAction();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ subject: '', category: 'payment', message: '' });
  return (
    <>
      <PageHeader title="Support" subtitle="Complaints, questions and help with payments, orders, bookings or your account." action={<Button onClick={() => setOpen(true)}>New ticket</Button>} />
      {!data ? <Loading /> : !data.length ? <Empty title="No tickets" action={<Button onClick={() => setOpen(true)}>Contact support</Button>} /> : (
        <div className="space-y-3">{data.map((t: any) => (
          <Link key={t.id} href={`${base}/${t.id}`} className="card flex flex-wrap items-center gap-3 p-4 hover:ring-acacia">
            <div className="min-w-0 flex-1"><div className="font-semibold">{t.subject}</div><div className="text-sm text-ink/60">{t.ticketNumber} · {humanize(t.category)} · updated {dateTime(t.updatedAt)}</div></div>
            <Badge status={t.priority === 'high' || t.priority === 'urgent' ? 'overdue' : 'draft'}>{humanize(t.priority)}</Badge><Badge status={t.status} />
          </Link>
        ))}</div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="New support ticket">
        <div className="space-y-4">
          <Field label="Subject"><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
          <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} options={['payment', 'membership', 'order', 'bnpl', 'appointment', 'hotel', 'business', 'complaint', 'other'].map((c) => ({ value: c, label: humanize(c) }))} /></Field>
          <Field label="Message"><Textarea rows={5} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
          <Button className="w-full" busy={busy} disabled={!f.subject || f.message.length < 5} onClick={() => run(async () => { await post('/support/tickets', f); setOpen(false); setF({ subject: '', category: 'payment', message: '' }); reload(); }, 'Ticket submitted')}>Submit</Button>
        </div>
      </Modal>
    </>
  );
}

export function TicketThread({ id, staff, back }: { id: string; staff?: boolean; back: string }) {
  const { data: t, reload } = useApi(`/support/tickets/${id}`);
  const { busy, run } = useAction();
  const [body, setBody] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [internal, setInternal] = useState(false);
  if (!t) return <Loading />;
  const send = () => run(async () => {
    const form = new FormData();
    form.append('body', body);
    if (internal) form.append('internal', 'true');
    if (file) form.append('file', file);
    await api(`/support/tickets/${id}/messages`, { method: 'POST', form });
    setBody(''); setFile(null); reload();
  });
  return (
    <>
      <PageHeader title={t.subject} subtitle={`${t.ticketNumber} · ${humanize(t.category)}${t.requester ? ` · ${t.requester.fullName} (${t.requester.email ?? t.requester.phone})` : ''}`} back={back} action={<><Badge status={t.status} />{staff && (
        <Select value={t.status} onChange={(e) => run(async () => { await api(`/admin/support/${id}`, { method: 'PATCH', body: { status: e.target.value } }); reload(); })} options={['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'].map((s) => ({ value: s, label: humanize(s) }))} />
      )}</>} />
      <div className="space-y-3">
        {t.messages.map((m: any) => (
          <div key={m.id} className={`max-w-2xl rounded-2xl p-4 ${m.internal ? 'bg-warning/10 ring-1 ring-warning/30' : m.fromStaff ? 'ml-auto bg-hide text-chalk' : 'bg-white ring-1 ring-black/5 dark:bg-ink-800'}`}>
            <div className="text-xs opacity-70">{m.author}{m.fromStaff ? ' · GAMBER support' : ''}{m.internal ? ' · internal note' : ''} · {dateTime(m.createdAt)}</div>
            <p className="mt-1 whitespace-pre-line">{m.body}</p>
            {m.fileId && <a href={privateFileUrl(m.fileId)!} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm underline">Attachment</a>}
          </div>
        ))}
      </div>
      {t.status !== 'closed' && (
        <Card className="mt-6">
          <Textarea rows={3} placeholder="Write a reply…" value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
            {staff && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />Internal note</label>}
            <Button className="ml-auto" busy={busy} disabled={!body.trim()} onClick={send}>Send</Button>
          </div>
        </Card>
      )}
    </>
  );
}
