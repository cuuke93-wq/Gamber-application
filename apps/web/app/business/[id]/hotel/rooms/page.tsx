'use client';
import { useState } from 'react';
import { useBusiness } from '@/components/role-shells';
import { Badge, Button, Card, FilePick, Field, Input, Loading, Modal, PageHeader, Select, Textarea } from '@/components/ui';
import { fileUrl, patch, post, upload } from '@/lib/api';
import { money, toMajor } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function Rooms() {
  const { id, business } = useBusiness();
  const { data, reload } = useApi(`/businesses/${id}/room-types`);
  const { busy, run } = useAction();
  const [edit, setEdit] = useState<any>(null);
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  if (!data || !business) return <Loading />;
  const open = (t?: any) => setEdit(t ? { ...t, price: toMajor(t.priceMinor), facilities: t.facilities.join(', ') } : { name: '', description: '', price: '', capacity: 2, facilities: '', status: 'active' });
  return (
    <>
      <PageHeader title="Room management" action={<Button onClick={() => open()}>Add room type</Button>} />
      <div className="space-y-5">
        {data.map((t: any) => (
          <Card key={t.id} title={<span>{t.name} <span className="text-sm font-normal text-ink/60">· {money(t.priceMinor, t.currency)}/night · up to {t.capacity}</span></span>} action={<div className="flex items-center gap-2"><Badge status={t.status} /><button className="link text-sm" onClick={() => open(t)}>Edit</button></div>}>
            <p className="text-sm text-ink/70">{t.description}</p>
            <div className="mt-2 flex flex-wrap gap-1">{t.facilities.map((f: string) => <span key={f} className="rounded bg-chalk-200 px-2 py-0.5 text-xs dark:bg-white/10">{f}</span>)}</div>
            <div className="mt-3 flex flex-wrap gap-2">{t.imageFileIds.map((f: string) => <img key={f} src={fileUrl(f)!} alt="" className="h-16 w-24 rounded-lg object-cover" />)}</div>
            <div className="mt-4 flex flex-wrap gap-2">
              {t.rooms.map((r: any) => (
                <button key={r.id} title="Toggle maintenance" onClick={() => run(async () => { await patch(`/businesses/${id}/rooms/${r.id}`, { status: r.status === 'available' ? 'maintenance' : 'available' }); reload(); })} className={`rounded-lg px-3 py-2 text-sm font-semibold ring-1 ${r.status === 'available' ? 'bg-success/10 text-success ring-success/30' : 'bg-danger/10 text-danger ring-danger/30'}`}>{r.number}{r.status !== 'available' && ' 🔧'}</button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <Field label="Add rooms (numbers, comma separated)"><Input value={numbers[t.id] ?? ''} onChange={(e) => setNumbers({ ...numbers, [t.id]: e.target.value })} placeholder="104, 105" /></Field>
              <Button variant="secondary" busy={busy} disabled={!numbers[t.id]} onClick={() => run(async () => { await post(`/businesses/${id}/rooms`, { roomTypeId: t.id, numbers: numbers[t.id].split(',').map((x) => x.trim()).filter(Boolean) }); setNumbers({ ...numbers, [t.id]: '' }); reload(); }, 'Rooms added')}>Add</Button>
              <FilePick label="Add photo" onFile={(f) => run(async () => { await upload(`/businesses/${id}/room-types/${t.id}/images`, f); reload(); })} busy={busy} />
            </div>
          </Card>
        ))}
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit room type' : 'Add room type'}>
        {edit && <div className="space-y-3">
          <Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label="Description"><Textarea value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label={`Price per night (${business.currency})`}><Input value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} /></Field><Field label="Capacity"><Input type="number" value={edit.capacity} onChange={(e) => setEdit({ ...edit, capacity: e.target.value })} /></Field></div>
          <Field label="Facilities (comma separated)"><Input value={edit.facilities} onChange={(e) => setEdit({ ...edit, facilities: e.target.value })} /></Field>
          <Field label="Status"><Select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} /></Field>
          <Button className="w-full" busy={busy} onClick={() => run(async () => { const body = { name: edit.name, description: edit.description || undefined, price: edit.price, capacity: Number(edit.capacity), facilities: edit.facilities.split(',').map((x: string) => x.trim()).filter(Boolean), status: edit.status }; if (edit.id) await patch(`/businesses/${id}/room-types/${edit.id}`, body); else await post(`/businesses/${id}/room-types`, body); setEdit(null); reload(); }, 'Saved')}>Save</Button>
        </div>}
      </Modal>
    </>
  );
}
