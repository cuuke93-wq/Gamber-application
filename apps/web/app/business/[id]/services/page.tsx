'use client';
import { useState } from 'react';
import { useBusiness } from '@/components/role-shells';
import { Badge, Button, Card, FilePick, Field, Input, Loading, Modal, PageHeader, Select, Table, Tabs, Textarea } from '@/components/ui';
import { patch, post, upload } from '@/lib/api';
import { dateTime, money, toMajor } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function Services() {
  const { id, business, can } = useBusiness();
  const [tab, setTab] = useState<'services' | 'bookings'>(can('services.manage') ? 'services' : 'bookings');
  const services = useApi(can('services.manage') ? `/businesses/${id}/services` : null);
  const bookings = useApi(can('bookings.manage') ? `/businesses/${id}/bookings` : null);
  const { busy, run } = useAction();
  const [edit, setEdit] = useState<any>(null);
  const [f, setF] = useState<any>({});
  if (!business) return <Loading />;
  const open = (s?: any) => { setEdit(s ?? {}); setF(s ? { name: s.name, description: s.description ?? '', price: toMajor(s.priceMinor), durationMinutes: s.durationMinutes, status: s.status } : { name: '', description: '', price: '', durationMinutes: 30, status: 'active' }); };
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });

  return (
    <>
      <PageHeader title="Services & bookings" action={tab === 'services' && <Button onClick={() => open()}>Add service</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[...(can('services.manage') ? [{ value: 'services' as const, label: 'Services' }] : []), ...(can('bookings.manage') ? [{ value: 'bookings' as const, label: 'Bookings', count: bookings.data?.filter((b: any) => b.b.status === 'pending').length }] : [])]} />
      {tab === 'services' && <Card pad={false}><div className="p-2"><Table rows={services.data} empty="No services yet" columns={[
        { key: 'name', label: 'Service', render: (s: any) => <><div className="font-medium">{s.name}</div><div className="text-xs text-ink/50">{s.durationMinutes} min</div></> },
        { key: 'p', label: 'Price', render: (s: any) => money(s.priceMinor, s.currency) },
        { key: 's', label: 'Availability', render: (s: any) => <Badge status={s.status} /> },
        { key: 'a', label: '', render: (s: any) => <button className="link text-sm" onClick={() => open(s)}>Edit</button> },
      ]} /></div></Card>}
      {tab === 'bookings' && <Card pad={false}><div className="p-2"><Table rows={bookings.data} empty="No bookings yet" columns={[
        { key: 'w', label: 'When', render: (r: any) => dateTime(r.b.scheduledAt) },
        { key: 's', label: 'Service', render: (r: any) => r.service },
        { key: 'c', label: 'Member', render: (r: any) => <>{r.customer}<div className="text-xs text-ink/50">{r.memberNumber}</div></> },
        { key: 'n', label: 'Note', render: (r: any) => r.b.note ?? '—' },
        { key: 'st', label: 'Status', render: (r: any) => <Badge status={r.b.status} /> },
        { key: 'a', label: '', render: (r: any) => <div className="flex gap-1">{r.b.status === 'pending' && <Button className="px-2 py-1 text-xs" onClick={() => run(async () => { await patch(`/businesses/${id}/bookings/${r.b.id}`, { status: 'confirmed' }); bookings.reload(); })}>Confirm</Button>}{r.b.status === 'confirmed' && <Button className="px-2 py-1 text-xs" onClick={() => run(async () => { await patch(`/businesses/${id}/bookings/${r.b.id}`, { status: 'completed' }); bookings.reload(); })}>Complete</Button>}{['pending', 'confirmed'].includes(r.b.status) && <Button variant="secondary" className="px-2 py-1 text-xs" onClick={() => run(async () => { await patch(`/businesses/${id}/bookings/${r.b.id}`, { status: 'cancelled' }); bookings.reload(); })}>Cancel</Button>}</div> },
      ]} /></div></Card>}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit service' : 'Add service'}>
        <div className="space-y-4">
          <Field label="Name"><Input value={f.name} onChange={set('name')} /></Field>
          <Field label="Description"><Textarea value={f.description} onChange={set('description')} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label={`Price (${business.currency})`}><Input value={f.price} onChange={set('price')} /></Field><Field label="Duration (min)"><Input type="number" value={f.durationMinutes} onChange={set('durationMinutes')} /></Field></div>
          <Field label="Availability"><Select value={f.status} onChange={set('status')} options={[{ value: 'active', label: 'Available' }, { value: 'draft', label: 'Hidden' }, { value: 'archived', label: 'Archived' }]} /></Field>
          {edit?.id && <FilePick label="Service image" onFile={(file) => run(async () => { await upload(`/businesses/${id}/services/${edit.id}/image`, file); }, 'Image uploaded')} busy={busy} />}
          <Button className="w-full" busy={busy} disabled={!f.name || !f.price} onClick={() => run(async () => { const body = { ...f, durationMinutes: Number(f.durationMinutes), description: f.description || undefined }; if (edit.id) await patch(`/businesses/${id}/services/${edit.id}`, body); else await post(`/businesses/${id}/services`, body); setEdit(null); services.reload(); }, 'Saved')}>Save</Button>
        </div>
      </Modal>
    </>
  );
}
