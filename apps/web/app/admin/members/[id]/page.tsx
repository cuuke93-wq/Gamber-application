'use client';
import { use, useState } from 'react';
import { Badge, Button, Card, ErrorBox, Field, KV, Loading, Modal, Notice, PageHeader, Select, Table, Textarea } from '@/components/ui';
import { post, privateFileUrl } from '@/lib/api';
import { date, dateTime, humanize, money } from '@/lib/format';
import { useAction, useApi, useAuth } from '@/lib/hooks';

export default function MemberReview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useAuth();
  const { data: m, error, reload } = useApi(`/admin/members/${id}`);
  const { busy, run } = useAction();
  const [modal, setModal] = useState<null | 'reject' | 'request_info' | 'suspend' | 'reactivate' | 'level'>(null);
  const [note, setNote] = useState('');
  const [level, setLevel] = useState('vip');
  if (error) return <ErrorBox error={error} />;
  if (!m) return <Loading />;
  const can = (p: string) => !!me?.permissions.includes(p);
  const pending = ['submitted', 'pending_review'].includes(m.status);
  const decide = (decision: string) => run(async () => { await post(`/admin/members/${id}/decision`, { decision, note: note || undefined }); setModal(null); setNote(''); reload(); }, 'Decision recorded');

  return (
    <>
      <PageHeader title={m.personal.fullName} subtitle={m.memberNumber ? `Member ID ${m.memberNumber}` : 'Application'} back="/admin/members" action={<>
        <Badge status={m.status} />{m.membership && <Badge status={m.membership.level} />}
        {pending && can('members.review') && <><Button busy={busy} onClick={() => decide('approve')} disabled={m.missing.length > 0}>Approve</Button><Button variant="secondary" onClick={() => setModal('request_info')}>Request info</Button><Button variant="danger" onClick={() => setModal('reject')}>Reject</Button></>}
        {m.membership && can('members.manage') && (m.membership.status === 'active' ? <Button variant="danger" onClick={() => setModal('suspend')}>Suspend</Button> : <Button variant="secondary" onClick={() => setModal('reactivate')}>Reactivate</Button>)}
        {m.membership && can('vip.manage') && <Button variant="secondary" onClick={() => { setLevel(m.membership.level === 'vip' ? 'standard' : 'vip'); setModal('level'); }}>Change level</Button>}
      </>} />
      {!m.revealed && <div className="mb-4"><Notice tone="warning">Sensitive fields are masked: your role lacks members.view_sensitive.</Notice></div>}
      {m.revealed && <div className="mb-4"><Notice>Decrypted sensitive data — this access has been recorded in the audit log.</Notice></div>}
      {pending && m.missing.length > 0 && <div className="mb-4"><Notice tone="warning">Incomplete: {m.missing.join(', ')}</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Personal">
          {m.personal.photoFileId && <img src={privateFileUrl(m.personal.photoFileId)!} alt="" className="mb-4 h-28 w-28 rounded-xl object-cover" />}
          <KV items={[['Full legal name', m.personal.fullName], ['Email', `${m.personal.email} ${m.personal.emailVerified ? '✓' : ''}`], ['Phone', `${m.personal.phone} ${m.personal.phoneVerified ? '✓' : ''}`], ['Gender', humanize(m.personal.gender)], ['Date of birth', date(m.personal.dateOfBirth)], ['Address', `${m.location.address ?? '—'}, ${m.location.neighborhood ?? ''}, ${m.location.district ?? ''}`]]} />
        </Card>
        <Card title="Identification">
          <KV items={[['Document type', humanize(m.identification?.idType)], ['Number', <span key="n" className="font-mono">{m.identification?.idNumber}</span>], ['Expiry', date(m.identification?.idExpiry)]]} />
          <div className="mt-4 space-y-1">{m.documents.map((d: any) => <a key={d.id} className="link block text-sm" href={privateFileUrl(d.fileId)!} target="_blank" rel="noreferrer">📄 {humanize(d.docType)} ({d.mime}, {Math.round(d.size / 1024)} KB)</a>)}</div>
        </Card>
        <Card title="Employment">{m.employment ? <KV items={[['Employer', m.employment.employerName], ['Address', m.employment.employerAddress], ['Phone', m.employment.employerPhone], ['Position', m.employment.position], ['Monthly salary', `${m.employment.monthlySalary} ${m.employment.salaryCurrency}`]]} /> : '—'}</Card>
        <Card title="Financial guarantor" action={m.guarantor && !m.guarantor.verifiedAt && can('members.review') && <Button variant="secondary" className="px-3 py-1 text-sm" onClick={() => run(async () => { await post(`/admin/members/${id}/guarantor/verify`); reload(); }, 'Guarantor verified')}>Mark verified</Button>}>
          {m.guarantor ? <KV items={[['Name', m.guarantor.fullName], ['Relationship', m.guarantor.relationship], ['Phone', m.guarantor.phone], ['Address', m.guarantor.address], ['Consent', dateTime(m.guarantor.consentGivenAt)], ['Verified', m.guarantor.verifiedAt ? dateTime(m.guarantor.verifiedAt) : 'Not yet']]} /> : '—'}
        </Card>
        <Card title="Membership history"><Table rows={m.history} empty="—" columns={[{ key: 'd', label: 'Date', render: (r: any) => dateTime(r.createdAt) }, { key: 'c', label: 'Change', render: (r: any) => `${humanize(r.fromLevel ?? 'new')} → ${humanize(r.toLevel)}` }, { key: 'reason', label: 'Reason' }]} /></Card>
        <Card title="Shopping history"><Table rows={m.purchases} empty="No purchases" columns={[{ key: 'b', label: 'Business', render: (r: any) => r.business ?? 'GAMBER' }, { key: 'a', label: 'Amount', render: (r: any) => money(r.finalMinor, r.currency) }, { key: 's', label: 'Status', render: (r: any) => <Badge status={r.status} /> }, { key: 'd', label: 'Paid', render: (r: any) => dateTime(r.paidAt) }]} /></Card>
      </div>
      <Modal open={!!modal} onClose={() => setModal(null)} title={humanize(modal ?? '')}>
        <div className="space-y-4">
          {modal === 'level' && <Field label="New level"><Select value={level} onChange={(e) => setLevel(e.target.value)} options={[{ value: 'standard', label: 'Standard' }, { value: 'vip', label: 'VIP' }]} /></Field>}
          <Field label={modal === 'request_info' ? 'What does the applicant need to provide?' : 'Reason'}><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <Button className="w-full" busy={busy} disabled={note.length < 3} variant={modal === 'reject' || modal === 'suspend' ? 'danger' : 'primary'} onClick={() => {
            if (modal === 'reject' || modal === 'request_info') decide(modal);
            else if (modal === 'level') run(async () => { await post(`/admin/members/${id}/membership`, { level, reason: note }); setModal(null); reload(); }, 'Membership level changed');
            else run(async () => { await post(`/admin/members/${id}/status`, { action: modal, reason: note }); setModal(null); reload(); }, 'Updated');
          }}>Confirm</Button>
        </div>
      </Modal>
    </>
  );
}
