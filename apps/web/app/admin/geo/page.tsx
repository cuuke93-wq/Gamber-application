'use client';
import { useState } from 'react';
import { Badge, Button, Card, Field, Input, Loading, Modal, Notice, PageHeader, Select, Table } from '@/components/ui';
import { patch, post } from '@/lib/api';
import { humanize } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function Geo() {
  const { data, reload } = useApi('/admin/geo');
  const { busy, run } = useAction();
  const [country, setCountry] = useState<any>(null);
  const [newCountry, setNewCountry] = useState<any>(null);
  const [city, setCity] = useState({ countryId: '', code: '', name: '', lat: '', lng: '' });
  const [district, setDistrict] = useState({ cityId: '', name: '' });
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader title="Countries, cities & regulated services" action={<Button variant="secondary" onClick={() => setNewCountry({ code: '', name: '', defaultCurrency: 'USD', phonePrefix: '+' })}>Add country</Button>} />
      <Notice tone="warning">Payments and BNPL can only be set to “live” when the deployment allows live financial services and (for BNPL) a licence/authorisation reference is recorded.</Notice>
      <Card title="Countries" className="mt-4"><Table rows={data.countries} columns={[
        { key: 'name', label: 'Country', render: (c: any) => `${c.name} (${c.code})` }, { key: 'defaultCurrency', label: 'Currency' }, { key: 'phonePrefix', label: 'Phone' },
        { key: 'p', label: 'Payments', render: (c: any) => <Badge status={c.paymentsMode} /> }, { key: 'b', label: 'BNPL', render: (c: any) => <><Badge status={c.bnplMode} />{c.bnplLicenseRef && <div className="text-xs">{c.bnplLicenseRef}</div>}</> },
        { key: 'a', label: 'Active', render: (c: any) => <Badge status={c.active ? 'active' : 'inactive'} /> }, { key: 'e', label: '', render: (c: any) => <button className="link text-sm" onClick={() => setCountry({ ...c })}>Configure</button> },
      ]} /></Card>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Cities">
          <Table rows={data.cities} columns={[{ key: 'name', label: 'City' }, { key: 'code', label: 'Code' }, { key: 'c', label: 'Country', render: (c: any) => data.countries.find((x: any) => x.id === c.countryId)?.name }, { key: 'a', label: 'Active', render: (c: any) => <button onClick={() => run(async () => { await patch(`/admin/cities/${c.id}`, { active: !c.active }); reload(); })}><Badge status={c.active ? 'active' : 'inactive'} /></button> }]} />
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Select value={city.countryId} onChange={(e) => setCity({ ...city, countryId: e.target.value })} placeholder="Country" options={data.countries.map((c: any) => ({ value: c.id, label: c.name }))} />
            <Input placeholder="Code (e.g. HGS)" value={city.code} onChange={(e) => setCity({ ...city, code: e.target.value })} />
            <Input placeholder="Name" value={city.name} onChange={(e) => setCity({ ...city, name: e.target.value })} />
            <div className="flex gap-1"><Input placeholder="Lat" value={city.lat} onChange={(e) => setCity({ ...city, lat: e.target.value })} /><Input placeholder="Lng" value={city.lng} onChange={(e) => setCity({ ...city, lng: e.target.value })} /></div>
            <Button className="col-span-2" busy={busy} disabled={!city.countryId || !city.name || !city.code} onClick={() => run(async () => { await post('/admin/cities', { countryId: city.countryId, code: city.code, name: city.name, lat: city.lat ? Number(city.lat) : undefined, lng: city.lng ? Number(city.lng) : undefined }); setCity({ countryId: '', code: '', name: '', lat: '', lng: '' }); reload(); }, 'City added')}>Add city</Button>
          </div>
        </Card>
        <Card title="Districts">
          <div className="max-h-80 overflow-y-auto"><Table rows={data.districts} columns={[{ key: 'name', label: 'District' }, { key: 'c', label: 'City', render: (d: any) => data.cities.find((c: any) => c.id === d.cityId)?.name }]} /></div>
          <div className="mt-4 flex gap-2"><Select value={district.cityId} onChange={(e) => setDistrict({ ...district, cityId: e.target.value })} placeholder="City" options={data.cities.map((c: any) => ({ value: c.id, label: c.name }))} /><Input placeholder="District name" value={district.name} onChange={(e) => setDistrict({ ...district, name: e.target.value })} /><Button busy={busy} disabled={!district.cityId || !district.name} onClick={() => run(async () => { await post('/admin/districts', district); setDistrict({ cityId: district.cityId, name: '' }); reload(); })}>Add</Button></div>
        </Card>
      </div>
      <Modal open={!!country} onClose={() => setCountry(null)} title={`Configure ${country?.name}`}>
        {country && <div className="space-y-3">
          <Field label="Payments mode"><Select value={country.paymentsMode} onChange={(e) => setCountry({ ...country, paymentsMode: e.target.value })} options={[{ value: 'sandbox', label: 'Sandbox' }, { value: 'live', label: 'Live' }]} /></Field>
          <Field label="BNPL mode"><Select value={country.bnplMode} onChange={(e) => setCountry({ ...country, bnplMode: e.target.value })} options={['disabled', 'sandbox', 'live'].map((m) => ({ value: m, label: humanize(m) }))} /></Field>
          <Field label="BNPL licence / authorisation reference"><Input value={country.bnplLicenseRef ?? ''} onChange={(e) => setCountry({ ...country, bnplLicenseRef: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={country.active} onChange={(e) => setCountry({ ...country, active: e.target.checked })} /> Active</label>
          <Button className="w-full" busy={busy} onClick={() => run(async () => { await patch(`/admin/countries/${country.id}`, { paymentsMode: country.paymentsMode, bnplMode: country.bnplMode, bnplLicenseRef: country.bnplLicenseRef || null, active: country.active }); setCountry(null); reload(); }, 'Country updated')}>Save</Button>
        </div>}
      </Modal>
      <Modal open={!!newCountry} onClose={() => setNewCountry(null)} title="Add country">
        {newCountry && <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2"><Field label="ISO code"><Input maxLength={2} value={newCountry.code} onChange={(e) => setNewCountry({ ...newCountry, code: e.target.value })} /></Field><Field label="Name"><Input value={newCountry.name} onChange={(e) => setNewCountry({ ...newCountry, name: e.target.value })} /></Field></div>
          <div className="grid grid-cols-2 gap-2"><Field label="Default currency"><Select value={newCountry.defaultCurrency} onChange={(e) => setNewCountry({ ...newCountry, defaultCurrency: e.target.value })} options={['USD', 'SOS', 'KES'].map((c) => ({ value: c, label: c }))} /></Field><Field label="Phone prefix"><Input value={newCountry.phonePrefix} onChange={(e) => setNewCountry({ ...newCountry, phonePrefix: e.target.value })} /></Field></div>
          <Button className="w-full" busy={busy} onClick={() => run(async () => { await post('/admin/countries', newCountry); setNewCountry(null); reload(); }, 'Country added (payments sandbox, BNPL disabled)')}>Add</Button>
        </div>}
      </Modal>
    </>
  );
}
