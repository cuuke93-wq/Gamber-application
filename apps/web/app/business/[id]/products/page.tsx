'use client';
import { useState } from 'react';
import { useBusiness } from '@/components/role-shells';
import { Badge, Button, Card, FilePick, Field, Input, Loading, Modal, PageHeader, Select, Table, Textarea } from '@/components/ui';
import { LogoMark } from '@/components/brand';
import { del, fileUrl, patch, post, upload } from '@/lib/api';
import { money, toMajor } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

const empty = { name: '', description: '', sku: '', price: '', stock: '0', status: 'active' };

export default function Products() {
  const { id, business } = useBusiness();
  const { data, reload } = useApi(`/businesses/${id}/products`);
  const { busy, run } = useAction();
  const [edit, setEdit] = useState<any>(null);
  const [f, setF] = useState<any>(empty);
  if (!business) return <Loading />;
  const open = (p?: any) => { setEdit(p ?? {}); setF(p ? { name: p.name, description: p.description ?? '', sku: p.sku ?? '', price: toMajor(p.priceMinor), stock: String(p.stock), status: p.status } : empty); };
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const save = () => run(async () => {
    const body = { ...f, stock: Number(f.stock), sku: f.sku || undefined, description: f.description || undefined };
    if (edit.id) await patch(`/businesses/${id}/products/${edit.id}`, body); else await post(`/businesses/${id}/products`, body);
    setEdit(null); reload();
  }, 'Product saved');

  return (
    <>
      <PageHeader title="Products" subtitle={`Prices in ${business.currency}. GAMBER applies member discounts automatically.`} action={<Button onClick={() => open()}>Add product</Button>} />
      <Card pad={false}><div className="p-2">
        <Table rows={data} empty="No products yet — add your first product." columns={[
          { key: 'img', label: '', render: (p: any) => p.images[0] ? <img src={fileUrl(p.images[0].fileId)!} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <LogoMark size={40} /> },
          { key: 'name', label: 'Product', render: (p: any) => <><div className="font-medium">{p.name}</div><div className="text-xs text-ink/50">{p.sku}</div></> },
          { key: 'price', label: 'Price', render: (p: any) => money(p.priceMinor, p.currency) },
          { key: 'stock', label: 'Stock', render: (p: any) => <span className={p.stock === 0 ? 'text-danger' : ''}>{p.stock}</span> },
          { key: 'sold', label: 'Sold', render: (p: any) => `${p.sold} · ${money(p.revenueMinor, p.currency)}` },
          { key: 'status', label: 'Status', render: (p: any) => <Badge status={p.status} /> },
          { key: 'a', label: '', render: (p: any) => <div className="flex gap-2"><button className="link text-sm" onClick={() => open(p)}>Edit</button><button className="text-sm text-danger" onClick={() => confirm(`Delete ${p.name}?`) && run(async () => { const r = await del(`/businesses/${id}/products/${p.id}`); reload(); return r; }, 'Removed')}>Delete</button></div> },
        ]} />
      </div></Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit product' : 'Add product'}>
        <div className="space-y-4">
          <Field label="Name"><Input value={f.name} onChange={set('name')} /></Field>
          <Field label="Description"><Textarea value={f.description} onChange={set('description')} /></Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label={`Price (${business.currency})`}><Input inputMode="decimal" value={f.price} onChange={set('price')} /></Field>
            <Field label="Stock"><Input type="number" min={0} value={f.stock} onChange={set('stock')} /></Field>
            <Field label="SKU"><Input value={f.sku} onChange={set('sku')} /></Field>
          </div>
          <Field label="Availability"><Select value={f.status} onChange={set('status')} options={[{ value: 'active', label: 'Active (visible)' }, { value: 'draft', label: 'Draft (hidden)' }, { value: 'archived', label: 'Archived' }]} /></Field>
          {edit?.id && (
            <div>
              <FilePick label="Add product photo" onFile={(file) => run(async () => { await upload(`/businesses/${id}/products/${edit.id}/images`, file); await reload(); }, 'Photo added')} busy={busy} hint="Up to 8 photos" />
              <div className="mt-2 flex flex-wrap gap-2">{(data?.find((p: any) => p.id === edit.id)?.images ?? []).map((i: any) => (
                <div key={i.id} className="relative"><img src={fileUrl(i.fileId)!} alt="" className="h-16 w-16 rounded-lg object-cover" /><button className="absolute -right-1 -top-1 h-5 w-5 rounded-full bg-danger text-xs text-white" onClick={() => run(async () => { await del(`/businesses/${id}/products/${edit.id}/images/${i.id}`); reload(); })}>×</button></div>
              ))}</div>
            </div>
          )}
          {!edit?.id && <p className="text-xs text-ink/55">Save the product first, then add photos.</p>}
          <Button className="w-full" busy={busy} disabled={!f.name || !f.price} onClick={save}>Save</Button>
        </div>
      </Modal>
    </>
  );
}
