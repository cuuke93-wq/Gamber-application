'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { RoleShell } from '@/components/role-shells';
import { Button, Card, Field, Input, Loading, Notice, PageHeader, Select, Textarea } from '@/components/ui';
import { post } from '@/lib/api';
import { useAction, useApi, useAuth, useRequireAuth } from '@/lib/hooks';

export default function RegisterBusinessPage() {
  return <Suspense fallback={<Loading />}><RegisterBusiness /></Suspense>;
}

function RegisterBusiness() {
  const { ready } = useRequireAuth();
  const { refresh, me } = useAuth();
  const geo = useApi('/geo');
  const router = useRouter();
  const params = useSearchParams();
  const kind = ['hospital', 'hotel'].includes(params.get('kind') ?? '') ? (params.get('kind') as 'hospital' | 'hotel') : null;
  const { busy, run } = useAction();
  const [f, setF] = useState<any>({ name: '', categoryId: '', description: '', countryId: '', cityId: '', district: '', address: '', lat: '', lng: '', phone: '', email: '', registrationNumber: '', currency: '', legalName: '', idNumber: '', ownerPhone: '', bankName: '', accountHolder: '', accountNumber: '', paymentProviderDetails: '' });
  const categories = (geo.data?.categories ?? []).filter((c: any) => !kind || c.kind === kind);
  useEffect(() => {
    if (kind && categories.length === 1) setF((prev: any) => (prev.categoryId ? prev : { ...prev, categoryId: categories[0].id }));
  }, [kind, categories.length]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ready || !geo.data) return <Loading />;
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const country = geo.data.countries.find((c: any) => c.id === f.countryId);
  const currencies = country ? (country.code === 'SO' ? ['USD', 'SOS'] : [country.defaultCurrency, 'USD']) : [];
  const locate = () => navigator.geolocation?.getCurrentPosition((p) => setF({ ...f, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) }));
  const submit = () => run(async () => {
    const b = await post('/businesses', {
      info: { name: f.name, categoryId: f.categoryId, description: f.description || undefined, countryId: f.countryId, cityId: f.cityId, district: f.district || undefined, address: f.address, lat: f.lat || undefined, lng: f.lng || undefined, phone: f.phone, email: f.email, registrationNumber: f.registrationNumber, currency: f.currency || undefined },
      owner: { legalName: f.legalName, idNumber: f.idNumber, phone: f.ownerPhone },
      finance: { bankName: f.bankName || undefined, accountHolder: f.accountHolder || undefined, accountNumber: f.accountNumber || undefined, paymentProviderDetails: f.paymentProviderDetails || undefined },
    });
    await refresh();
    router.push(`/business/${b.id}/profile`);
  }, 'Application created — now upload your documents');

  return (
    <RoleShell>
      <PageHeader title={kind === 'hospital' ? 'Register a hospital or clinic' : kind === 'hotel' ? 'Register a hotel' : 'Register a business'} subtitle={kind === 'hospital' ? 'After approval you can add departments, doctors and schedules, take bookings and run the reception queue.' : kind === 'hotel' ? 'After approval you can add room types, rooms, prices and availability and accept reservations.' : 'Only verified businesses can publish products and accept GAMBER payments.'} />
      {me?.accountType === 'member' && <div className="mb-4"><Notice>You are registering a business from a member account. You can manage both from the same login.</Notice></div>}
      <div className="space-y-6">
        <Card title="Business information">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Business name"><Input value={f.name} onChange={set('name')} /></Field>
            <Field label="Category"><Select value={f.categoryId} onChange={set('categoryId')} placeholder="Select" options={categories.map((c: any) => ({ value: c.id, label: c.name }))} /></Field>
            <Field label="Description" className="sm:col-span-2"><Textarea value={f.description} onChange={set('description')} /></Field>
            <Field label="Country"><Select value={f.countryId} onChange={(e) => setF({ ...f, countryId: e.target.value, cityId: '', currency: '' })} placeholder="Select" options={geo.data.countries.map((c: any) => ({ value: c.id, label: c.name }))} /></Field>
            <Field label="City"><Select value={f.cityId} onChange={set('cityId')} placeholder="Select" options={geo.data.cities.filter((c: any) => c.countryId === f.countryId).map((c: any) => ({ value: c.id, label: c.name }))} /></Field>
            <Field label="District"><Select value={f.district} onChange={set('district')} placeholder="Select" options={geo.data.districts.filter((d: any) => d.cityId === f.cityId).map((d: any) => ({ value: d.name, label: d.name }))} /></Field>
            <Field label="Pricing currency"><Select value={f.currency} onChange={set('currency')} placeholder="Country default" options={currencies.map((c: string) => ({ value: c, label: c }))} /></Field>
            <Field label="Physical address" className="sm:col-span-2"><Input value={f.address} onChange={set('address')} /></Field>
            <Field label="GPS latitude"><Input value={f.lat} onChange={set('lat')} /></Field>
            <Field label="GPS longitude"><div className="flex gap-2"><Input value={f.lng} onChange={set('lng')} /><Button type="button" variant="secondary" onClick={locate}>📍</Button></div></Field>
            <Field label="Business phone"><Input value={f.phone} onChange={set('phone')} /></Field>
            <Field label="Business email"><Input type="email" value={f.email} onChange={set('email')} /></Field>
            <Field label="Business registration number"><Input value={f.registrationNumber} onChange={set('registrationNumber')} /></Field>
          </div>
        </Card>
        <Card title="Owner information">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Owner full legal name"><Input value={f.legalName} onChange={set('legalName')} /></Field>
            <Field label="Passport / National ID number"><Input value={f.idNumber} onChange={set('idNumber')} /></Field>
            <Field label="Owner contact number"><Input value={f.ownerPhone} onChange={set('ownerPhone')} /></Field>
          </div>
          <p className="mt-3 text-sm text-ink/60">You will upload the owner ID, owner photo, registration certificate and licence on the next screen.</p>
        </Card>
        <Card title="Settlement details (verified separately)">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Bank name"><Input value={f.bankName} onChange={set('bankName')} /></Field>
            <Field label="Account holder name"><Input value={f.accountHolder} onChange={set('accountHolder')} /></Field>
            <Field label="Account number"><Input value={f.accountNumber} onChange={set('accountNumber')} /></Field>
            <Field label="Mobile-money merchant details (optional)"><Input value={f.paymentProviderDetails} onChange={set('paymentProviderDetails')} placeholder="e.g. EVC merchant no." /></Field>
          </div>
        </Card>
        <Button busy={busy} className="w-full py-3 sm:w-auto" onClick={submit}>Create application</Button>
      </div>
    </RoleShell>
  );
}
