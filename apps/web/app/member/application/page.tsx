'use client';
import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Card, FilePick, Field, Input, Loading, Notice, PageHeader, Select, Textarea } from '@/components/ui';
import { del, post, privateFileUrl, put, upload } from '@/lib/api';
import { humanize } from '@/lib/format';
import { useAction, useApi, useAuth } from '@/lib/hooks';

const STEPS = ['Personal', 'Location', 'Identification', 'Employment', 'Guarantor', 'Review'];

export default function Application() {
  const { refresh } = useAuth();
  const geo = useApi('/geo');
  const app = useApi('/members/application');
  const { busy, run } = useAction();
  const [step, setStep] = useState(0);
  const [f, setF] = useState<any>({});
  const a = app.data;
  const editable = a && ['draft', 'info_required'].includes(a.status);

  const initialised = useRef(false);
  useEffect(() => {
    // Initialise once: later reloads (e.g. after a document upload) must not wipe what the member is typing.
    if (!a || initialised.current) return;
    initialised.current = true;
    setF({
      fullName: a.personal.fullName, gender: a.personal.gender ?? '', dateOfBirth: a.personal.dateOfBirth ?? '',
      countryId: a.location.countryId ?? '', cityId: a.location.cityId ?? '', district: a.location.district ?? '', neighborhood: a.location.neighborhood ?? '', address: a.location.address ?? '',
      idType: a.identification?.idType ?? 'national_id', idNumber: '', idExpiry: a.identification?.idExpiry ?? '',
      employerName: a.employment?.employerName ?? '', employerAddress: '', employerPhone: '', position: a.employment?.position ?? '', monthlySalary: '', salaryCurrency: a.employment?.salaryCurrency ?? 'USD',
      gName: a.guarantor?.fullName ?? '', gPhone: '', gRelationship: a.guarantor?.relationship ?? '', gAddress: '', gConsent: !!a.guarantor?.consentGivenAt,
    });
  }, [a]);
  if (!a || !geo.data) return <Loading />;
  const set = (k: string) => (e: any) => setF((x: any) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const cities = geo.data.cities.filter((c: any) => c.countryId === f.countryId);
  const districts = geo.data.districts.filter((d: any) => d.cityId === f.cityId);

  const save = (section: string, body: any) => run(async () => { await put('/members/application', { [section]: body }); await app.reload(); setStep((s) => s + 1); }, 'Saved');
  const doUpload = (docType: string) => (file: File) => run(async () => { await upload('/members/application/documents', file, { docType }); await app.reload(); }, 'Uploaded');

  return (
    <>
      <PageHeader title="Membership application" subtitle="Your information is encrypted and only visible to GAMBER verification officers." action={<Badge status={a.status} />} />
      {a.status === 'info_required' && a.reviewNote && <div className="mb-4"><Notice tone="warning">Reviewer request: {a.reviewNote}</Notice></div>}
      {!editable && <div className="mb-4"><Notice tone={a.status === 'approved' ? 'success' : 'info'}>{a.status === 'approved' ? `Approved — Member ID ${a.memberNumber}` : `Status: ${humanize(a.status)}. You will be notified when the review is complete.`}</Notice></div>}
      <div className="mb-6 flex gap-1 overflow-x-auto">
        {STEPS.map((s, i) => <button key={s} onClick={() => setStep(i)} className={`flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold sm:text-sm ${i === step ? 'bg-hide text-chalk' : i < step ? 'bg-acacia/30 text-hide' : 'bg-chalk-200 text-ink/60 dark:bg-white/10'}`}>{i + 1}. {s}</button>)}
      </div>
      <fieldset disabled={!editable || busy}>
        {step === 0 && (
          <Card title="Personal information">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full legal name" hint="Exactly as on your passport / national ID" className="sm:col-span-2"><Input value={f.fullName} onChange={set('fullName')} /></Field>
              <Field label="Gender (optional)"><Select value={f.gender} onChange={set('gender')} placeholder="Prefer not to say" options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }, { value: 'prefer_not_to_say', label: 'Prefer not to say' }]} /></Field>
              <Field label="Date of birth (optional)"><Input type="date" value={f.dateOfBirth} onChange={set('dateOfBirth')} /></Field>
            </div>
            <div className="mt-4"><FilePick label="Profile photograph" hint={a.personal.photoFileId ? 'Photo uploaded ✓ — upload again to replace' : 'Clear, front-facing photo (JPG/PNG)'} onFile={doUpload('photo')} busy={busy} /></div>
            {a.personal.photoFileId && <img src={privateFileUrl(a.personal.photoFileId)!} alt="" className="mt-3 h-24 w-24 rounded-xl object-cover" />}
            <Button className="mt-5" onClick={() => save('personal', { fullName: f.fullName, gender: f.gender || undefined, dateOfBirth: f.dateOfBirth || undefined })}>Save &amp; continue</Button>
          </Card>
        )}
        {step === 1 && (
          <Card title="Location">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Country"><Select value={f.countryId} onChange={(e) => setF({ ...f, countryId: e.target.value, cityId: '', district: '' })} placeholder="Select" options={geo.data.countries.map((c: any) => ({ value: c.id, label: c.name }))} /></Field>
              <Field label="City"><Select value={f.cityId} onChange={(e) => setF({ ...f, cityId: e.target.value, district: '' })} placeholder="Select" options={cities.map((c: any) => ({ value: c.id, label: c.name }))} /></Field>
              <Field label="District"><Select value={f.district} onChange={set('district')} placeholder="Select" options={districts.map((d: any) => ({ value: d.name, label: d.name }))} /></Field>
              <Field label="Neighborhood"><Input value={f.neighborhood} onChange={set('neighborhood')} /></Field>
              <Field label="Residential address" className="sm:col-span-2"><Textarea value={f.address} onChange={set('address')} /></Field>
            </div>
            <Button className="mt-5" onClick={() => save('location', { countryId: f.countryId, cityId: f.cityId, district: f.district, neighborhood: f.neighborhood, address: f.address })}>Save &amp; continue</Button>
          </Card>
        )}
        {step === 2 && (
          <Card title="Identification">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Document type"><Select value={f.idType} onChange={set('idType')} options={[{ value: 'national_id', label: 'National ID' }, { value: 'passport', label: 'Passport' }]} /></Field>
              <Field label="Document number" hint={a.identification?.idNumber ? `On file: ${a.identification.idNumber}` : undefined}><Input value={f.idNumber} onChange={set('idNumber')} placeholder={a.identification?.idNumber ? 'Re-enter to change' : ''} /></Field>
              <Field label="Expiry date"><Input type="date" value={f.idExpiry} onChange={set('idExpiry')} /></Field>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <FilePick label={f.idType === 'passport' ? 'Passport photo page' : 'ID card – front'} accept="image/jpeg,image/png,image/webp,application/pdf" hint="JPG, PNG or PDF, max 8 MB" onFile={doUpload(f.idType === 'passport' ? 'passport' : 'id_front')} busy={busy} />
              {f.idType !== 'passport' && <FilePick label="ID card – back" accept="image/jpeg,image/png,image/webp,application/pdf" onFile={doUpload('id_back')} busy={busy} />}
            </div>
            <ul className="mt-3 space-y-1 text-sm">
              {a.documents.map((d: any) => <li key={d.id} className="flex items-center gap-3"><span className="text-success">✓</span>{humanize(d.docType)} <a className="link" href={privateFileUrl(d.fileId)!} target="_blank" rel="noreferrer">view</a>{editable && <button className="text-danger" onClick={() => run(async () => { await del(`/members/application/documents/${d.id}`); app.reload(); })}>remove</button>}</li>)}
            </ul>
            <Button className="mt-5" onClick={() => (f.idNumber ? save('identification', { idType: f.idType, idNumber: f.idNumber, idExpiry: f.idExpiry || undefined }) : setStep(3))}>Save &amp; continue</Button>
          </Card>
        )}
        {step === 3 && (
          <Card title="Employment information">
            {a.employment && <p className="mb-3 text-sm text-ink/60">On file: {a.employment.employerName}, {a.employment.position}. Re-enter all fields to update.</p>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Employer name"><Input value={f.employerName} onChange={set('employerName')} /></Field>
              <Field label="Position"><Input value={f.position} onChange={set('position')} /></Field>
              <Field label="Employer address"><Input value={f.employerAddress} onChange={set('employerAddress')} /></Field>
              <Field label="Employer phone"><Input value={f.employerPhone} onChange={set('employerPhone')} /></Field>
              <Field label="Monthly salary"><Input inputMode="decimal" value={f.monthlySalary} onChange={set('monthlySalary')} /></Field>
              <Field label="Salary currency"><Select value={f.salaryCurrency} onChange={set('salaryCurrency')} options={['USD', 'SOS', 'KES'].map((c) => ({ value: c, label: c }))} /></Field>
            </div>
            <Button className="mt-5" onClick={() => (f.employerAddress ? save('employment', { employerName: f.employerName, employerAddress: f.employerAddress, employerPhone: f.employerPhone, position: f.position, monthlySalary: f.monthlySalary, salaryCurrency: f.salaryCurrency }) : setStep(4))}>Save &amp; continue</Button>
          </Card>
        )}
        {step === 4 && (
          <Card title="Financial guarantor">
            {a.guarantor && <p className="mb-3 text-sm text-ink/60">On file: {a.guarantor.fullName} ({a.guarantor.relationship}). Re-enter all fields to update.</p>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Guarantor full name"><Input value={f.gName} onChange={set('gName')} /></Field>
              <Field label="Relationship to you"><Input value={f.gRelationship} onChange={set('gRelationship')} /></Field>
              <Field label="Guarantor phone"><Input value={f.gPhone} onChange={set('gPhone')} /></Field>
              <Field label="Guarantor address"><Input value={f.gAddress} onChange={set('gAddress')} /></Field>
            </div>
            <label className="mt-4 flex items-start gap-2 text-sm"><input type="checkbox" checked={f.gConsent} onChange={set('gConsent')} className="mt-1 accent-[#6B3A1E]" /><span>I confirm my guarantor has agreed to act as my financial guarantor and consented to GAMBER contacting them for verification.</span></label>
            <Button className="mt-5" onClick={() => (f.gPhone ? save('guarantor', { fullName: f.gName, phone: f.gPhone, relationship: f.gRelationship, address: f.gAddress, consent: f.gConsent }) : setStep(5))}>Save &amp; continue</Button>
          </Card>
        )}
        {step === 5 && (
          <Card title="Review & submit">
            {a.missing?.length ? <Notice tone="warning">Still needed: {a.missing.join(' · ')}</Notice> : <Notice tone="success">Everything is complete.</Notice>}
            <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
              <div><b>Name:</b> {a.personal.fullName}</div><div><b>Phone:</b> {a.personal.phone} {a.personal.phoneVerified ? '✓' : '(unverified)'}</div>
              <div><b>Address:</b> {a.location.address ?? '—'}</div><div><b>ID:</b> {a.identification?.idNumber ?? '—'}</div>
              <div><b>Employer:</b> {a.employment?.employerName ?? '—'}</div><div><b>Guarantor:</b> {a.guarantor?.fullName ?? '—'}</div>
            </div>
            <Button className="mt-6" busy={busy} disabled={!!a.missing?.length} onClick={() => run(async () => { await post('/members/application/submit'); await app.reload(); await refresh(); }, 'Application submitted')}>Submit application</Button>
          </Card>
        )}
      </fieldset>
    </>
  );
}
