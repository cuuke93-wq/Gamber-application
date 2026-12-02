'use client';
import { useState } from 'react';
import { Badge, Button, Card, Field, KV, Modal, PageHeader, Select, Table, Textarea } from '@/components/ui';
import { patch } from '@/lib/api';
import { dateTime, humanize } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

const STATUSES = ['new', 'in_progress', 'closed'];
const KINDS = ['contact', 'partnership', 'business', 'hospital', 'hotel'];

/** Enquiries submitted through the public website's contact and partner forms. */
export default function InquiriesAdmin() {
  const [status, setStatus] = useState('new');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams({ page: String(page), pageSize: '50', ...(status && { status }), ...(kind && { kind }) });
  const list = useApi(`/admin/inquiries?${qs}`);
  const [open, setOpen] = useState<any>(null);
  const [note, setNote] = useState('');
  const { busy, run } = useAction();
  const show = (r: any) => { setOpen(r); setNote(r.staffNote ?? ''); };
  const save = (next?: string) => run(async () => {
    await patch(`/admin/inquiries/${open.id}`, { staffNote: note, ...(next && { status: next }) });
    setOpen(null); list.reload();
  }, 'Enquiry updated');

  return (
    <>
      <PageHeader title="Website enquiries" subtitle="Messages from the public Contact, Partner, Hospital and Hotel registration pages."
        action={<div className="flex gap-2">
          <Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} placeholder="All statuses" options={STATUSES.map((s) => ({ value: s, label: humanize(s) }))} />
          <Select aria-label="Type" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }} placeholder="All types" options={KINDS.map((s) => ({ value: s, label: humanize(s) }))} />
        </div>} />
      <Card pad={false}><div className="p-2"><Table rows={list.data?.items} onRow={show} empty="No enquiries" columns={[
        { key: 'r', label: 'Enquiry', render: (r: any) => <><div className="font-medium">{r.topic}</div><div className="text-xs text-ink/50">{r.reference} · {humanize(r.kind)}</div></> },
        { key: 'f', label: 'From', render: (r: any) => <><div>{r.name}{r.organisation ? ` · ${r.organisation}` : ''}</div><div className="text-xs text-ink/50">{r.email}</div></> },
        { key: 'c', label: 'City', render: (r: any) => r.city ?? '—' },
        { key: 's', label: 'Status', render: (r: any) => <Badge status={r.status === 'new' ? 'pending' : r.status === 'closed' ? 'resolved' : 'in_progress'}>{humanize(r.status)}</Badge> },
        { key: 'd', label: 'Received', render: (r: any) => dateTime(r.createdAt) },
      ]} /></div></Card>
      {list.data && list.data.pages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3">
          <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Previous</Button>
          <span className="text-sm">Page {page} of {list.data.pages}</span>
          <Button variant="secondary" disabled={page >= list.data.pages} onClick={() => setPage(page + 1)}>Next →</Button>
        </div>
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} title={open ? `${open.reference} · ${humanize(open.kind)}` : ''} wide>
        {open && (
          <div className="space-y-4">
            <KV items={[['Name', open.name], ['Email', <a key="e" className="link" href={`mailto:${open.email}`}>{open.email}</a>], ['Phone', open.phone ? <a key="p" className="link" href={`tel:${open.phone}`}>{open.phone}</a> : '—'], ['Organisation', open.organisation ?? '—'], ['City', open.city ?? '—'], ['Topic', open.topic], ['Received', dateTime(open.createdAt)], ['Status', humanize(open.status)]]} />
            <div className="whitespace-pre-wrap rounded-xl bg-chalk-200/60 p-4 text-sm dark:bg-white/5">{open.message}</div>
            <Field label="Internal note"><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="flex flex-wrap gap-2">
              <Button busy={busy} variant="secondary" onClick={() => save()}>Save note</Button>
              {open.status !== 'in_progress' && <Button busy={busy} onClick={() => save('in_progress')}>Mark in progress</Button>}
              {open.status !== 'closed' && <Button busy={busy} onClick={() => save('closed')}>Close enquiry</Button>}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
