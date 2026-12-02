'use client';
import { useEffect, useState } from 'react';
import { useBusiness } from '@/components/role-shells';
import { Badge, Button, Card, FilePick, Field, Input, KV, Loading, Notice, PageHeader, Textarea } from '@/components/ui';
import { fileUrl, patch, post, privateFileUrl, upload } from '@/lib/api';
import { humanize } from '@/lib/format';
import { useAction, useApi, useAuth } from '@/lib/hooks';

export default function Profile() {
  const { id } = useBusiness();
  const { refresh } = useAuth();
  const { data: b, reload } = useApi(`/businesses/${id}/manage`);
  const { busy, run } = useAction();
  const [f, setF] = useState<any>(null);
  useEffect(() => { if (b) setF({ name: b.name, description: b.description ?? '', address: b.address, district: b.district ?? '', phone: b.phone ?? '', email: b.email ?? '', lat: b.lat ?? '', lng: b.lng ?? '' }); }, [b]);
  if (!b || !f) return <Loading />;
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const doc = (docType: string) => (file: File) => run(async () => { await upload(`/businesses/${id}/documents`, file, { docType }); await reload(); }, 'Document uploaded');
  const img = (kind: string) => (file: File) => run(async () => { await upload(`/businesses/${id}/images`, file, { kind }); await reload(); }, 'Image uploaded');

  return (
    <>
      <PageHeader title="Business profile" action={<Badge status={b.status} />} />
      {['info_required', 'rejected'].includes(b.status) && (
        <div className="mb-4 space-y-2"><Notice tone="warning">{b.reviewNote}</Notice><Button busy={busy} onClick={() => run(async () => { await post(`/businesses/${id}/resubmit`); await reload(); await refresh(); }, 'Resubmitted for review')}>Resubmit for review</Button></div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Public profile">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" className="sm:col-span-2"><Input value={f.name} onChange={set('name')} /></Field>
            <Field label="Description" className="sm:col-span-2"><Textarea rows={4} value={f.description} onChange={set('description')} /></Field>
            <Field label="Address" className="sm:col-span-2"><Input value={f.address} onChange={set('address')} /></Field>
            <Field label="District"><Input value={f.district} onChange={set('district')} /></Field>
            <Field label="Phone"><Input value={f.phone} onChange={set('phone')} /></Field>
            <Field label="Email"><Input value={f.email} onChange={set('email')} /></Field>
            <Field label="Latitude"><Input value={f.lat} onChange={set('lat')} /></Field>
            <Field label="Longitude"><Input value={f.lng} onChange={set('lng')} /></Field>
          </div>
          <Button className="mt-4" busy={busy} onClick={() => run(async () => { await patch(`/businesses/${id}`, { ...f, lat: f.lat === '' ? undefined : f.lat, lng: f.lng === '' ? undefined : f.lng, district: f.district || undefined }); await reload(); }, 'Profile saved')}>Save</Button>
        </Card>
        <div className="space-y-6">
          <Card title="Legal documents">
            <p className="mb-3 text-sm text-ink/60">Stored encrypted. Only GAMBER verification officers and your managers can view them.</p>
            <div className="space-y-2">
              {[['registration_certificate', 'Business registration certificate'], ['license', 'Business licence'], ['permit', 'Other permits'], ['owner_id', 'Owner ID / passport'], ['owner_photo', 'Owner photograph']].map(([t, l]) => <FilePick key={t} label={l} accept="image/jpeg,image/png,image/webp,application/pdf" onFile={doc(t)} busy={busy} />)}
            </div>
            <ul className="mt-3 space-y-1 text-sm">{b.documents.map((d: any) => <li key={d.id}><span className="text-success">✓</span> {humanize(d.docType)} · <a className="link" target="_blank" rel="noreferrer" href={privateFileUrl(d.fileId)!}>view</a></li>)}</ul>
          </Card>
          <Card title="Images">
            <div className="grid gap-2">
              <FilePick label="Logo" onFile={img('logo')} busy={busy} />
              <FilePick label="Cover photo" onFile={img('cover')} busy={busy} />
              <FilePick label="Gallery photo" onFile={img('gallery')} busy={busy} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">{[b.logoFileId, b.coverFileId, ...b.images].filter(Boolean).map((fid: string) => <img key={fid} src={fileUrl(fid)!} alt="" className="h-16 w-16 rounded-lg object-cover" />)}</div>
          </Card>
          <Card title="Registration details">
            <KV items={[['Category', b.category.name], ['City', `${b.city.name}, ${b.country.name}`], ['Currency', b.currency], ['Registration no.', b.registrationNumber], ['Owner', b.owner?.legalName], ['Owner ID', b.owner?.idNumber], ['Settlement account', b.finance ? `${b.finance.bankName ?? ''} ${b.finance.accountNumber ?? ''}` : '—'], ['Financial verification', <Badge key="f" status={b.finance?.financialStatus} />]]} />
          </Card>
        </div>
      </div>
    </>
  );
}
