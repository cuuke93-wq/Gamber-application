'use client';
import { use, useState } from 'react';
import { Badge, Button, Card, ErrorBox, Field, KV, Loading, Modal, Notice, PageHeader, Textarea } from '@/components/ui';
import { post, privateFileUrl } from '@/lib/api';
import { dateTime, humanize } from '@/lib/format';
import { useAction, useApi, useAuth } from '@/lib/hooks';

export default function BusinessReview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useAuth();
  const { data: b, error, reload } = useApi(`/admin/businesses/${id}`);
  const { busy, run } = useAction();
  const [modal, setModal] = useState<string | null>(null);
  const [note, setNote] = useState('');
  if (error) return <ErrorBox error={error} />;
  if (!b) return <Loading />;
  const can = (p: string) => !!me?.permissions.includes(p);
  const open = ['pending', 'under_review', 'info_required'].includes(b.status);
  const decide = (decision: string, n?: string) => run(async () => { await post(`/admin/businesses/${id}/decision`, { decision, note: n || undefined }); setModal(null); setNote(''); reload(); }, 'Decision recorded');
  return (
    <>
      <PageHeader title={b.name} subtitle={<><span className="font-mono">{b.code}</span> · {b.category.name} · {b.city.name}, {b.country.name}</>} back="/admin/businesses" action={<>
        <Badge status={b.status} />
        {open && can('businesses.review') && <>{b.status === 'pending' && <Button variant="secondary" onClick={() => decide('under_review')}>Start review</Button>}<Button busy={busy} onClick={() => decide('approve')}>Approve</Button><Button variant="secondary" onClick={() => setModal('request_info')}>Request info</Button><Button variant="danger" onClick={() => setModal('reject')}>Reject</Button></>}
        {can('businesses.manage') && b.status === 'approved' && <Button variant="danger" onClick={() => setModal('suspend')}>Suspend</Button>}
        {can('businesses.manage') && b.status === 'suspended' && <Button variant="secondary" onClick={() => setModal('reactivate')}>Reactivate</Button>}
      </>} />
      <div className="mb-4"><Notice>Sensitive owner and bank details are decrypted for verification; this view is recorded in the audit log.</Notice></div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Business information"><KV items={[['Name', b.name], ['Type', humanize(b.kind)], ['Registration no.', b.registrationNumber], ['Address', `${b.address}${b.district ? `, ${b.district}` : ''}`], ['GPS', b.lat ? `${b.lat}, ${b.lng}` : '—'], ['Phone', b.phone], ['Email', b.email], ['Currency', b.currency], ['Owner account', `${b.ownerAccount.fullName} · ${b.ownerAccount.email}`], ['Registered', dateTime(b.createdAt)]]} /><p className="mt-4 whitespace-pre-line text-sm">{b.description}</p></Card>
        <div className="space-y-6">
          <Card title="Legal documents">{b.documents.length ? b.documents.map((d: any) => <a key={d.id} className="link block py-1 text-sm" href={privateFileUrl(d.fileId)!} target="_blank" rel="noreferrer">📄 {humanize(d.docType)} · {dateTime(d.createdAt)}</a>) : <p className="text-sm text-danger">No documents uploaded</p>}</Card>
          <Card title="Owner"><KV items={[['Legal name', b.owner?.legalName], ['ID number', <span key="i" className="font-mono">{b.owner?.idNumber}</span>], ['Phone', b.owner?.phone]]} /></Card>
          <Card title="Settlement account" action={can('businesses.review') && b.finance?.financialStatus !== 'verified' && <Button className="px-3 py-1 text-sm" onClick={() => run(async () => { await post(`/admin/businesses/${id}/financial`, { status: 'verified' }); reload(); }, 'Financial details verified')}>Verify</Button>}>
            <KV items={[['Bank', b.finance?.bankName], ['Account holder', b.finance?.accountHolder], ['Account number', <span key="a" className="font-mono">{b.finance?.accountNumber}</span>], ['Mobile money', b.finance?.paymentProviderDetails], ['Status', <Badge key="s" status={b.finance?.financialStatus} />]]} />
          </Card>
        </div>
      </div>
      <Modal open={!!modal} onClose={() => setModal(null)} title={humanize(modal ?? '')}>
        <div className="space-y-4"><Field label="Note to the business"><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <Button className="w-full" busy={busy} disabled={note.length < 3} onClick={() => (modal === 'suspend' || modal === 'reactivate' ? run(async () => { await post(`/admin/businesses/${id}/status`, { action: modal, reason: note }); setModal(null); reload(); }, 'Updated') : decide(modal!, note))}>Confirm</Button></div>
      </Modal>
    </>
  );
}
