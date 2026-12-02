'use client';
import { useState } from 'react';
import { useBusiness } from '@/components/role-shells';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Table } from '@/components/ui';
import { api, patch, post } from '@/lib/api';
import { humanize } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

const ROLES = ['manager', 'cashier', 'sales', 'booking_manager', 'receptionist', 'hospital_manager', 'doctor', 'hotel_manager'];

export default function Staff() {
  const { id } = useBusiness();
  const { data, reload } = useApi(`/businesses/${id}/staff`);
  const { busy, run } = useAction();
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<any>(null);
  const [f, setF] = useState<any>({ fullName: '', email: '', phone: '', temporaryPassword: '', staffRole: 'cashier' });
  if (!data) return <Loading />;
  const togglePerm = (p: string) => setEdit({ ...edit, permissions: edit.permissions.includes(p) ? edit.permissions.filter((x: string) => x !== p) : [...edit.permissions, p] });
  return (
    <>
      <PageHeader title="Staff accounts" subtitle="Give employees exactly the access they need." action={<Button onClick={() => setOpen(true)}>Add staff</Button>} />
      <Card pad={false}><div className="p-2"><Table rows={data.staff} empty="No staff yet" columns={[
        { key: 'n', label: 'Name', render: (s: any) => <><div className="font-medium">{s.fullName}</div><div className="text-xs text-ink/50">{s.email} · {s.phone}</div></> },
        { key: 'r', label: 'Role', render: (s: any) => humanize(s.staffRole) },
        { key: 'p', label: 'Permissions', render: (s: any) => <div className="flex max-w-md flex-wrap gap-1">{s.permissions.map((p: string) => <span key={p} className="rounded bg-chalk-200 px-1.5 py-0.5 text-[11px] dark:bg-white/10">{p}</span>)}</div> },
        { key: 's', label: 'Status', render: (s: any) => <Badge status={s.active ? 'active' : 'inactive'} /> },
        { key: 'a', label: '', render: (s: any) => <div className="flex gap-2"><button className="link text-sm" onClick={() => setEdit({ ...s })}>Edit</button>{s.active && <button className="text-sm text-danger" onClick={() => confirm('Deactivate this staff account?') && run(async () => { await api(`/businesses/${id}/staff/${s.id}`, { method: 'DELETE' }); reload(); })}>Remove</button>}</div> },
      ]} /></div></Card>
      <Modal open={open} onClose={() => setOpen(false)} title="Add staff member">
        <div className="space-y-4">
          <Field label="Full name"><Input value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Email"><Input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field><Field label="Phone"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field></div>
          <Field label="Temporary password" hint="Share securely; they should change it after first sign-in."><Input value={f.temporaryPassword} onChange={(e) => setF({ ...f, temporaryPassword: e.target.value })} /></Field>
          <Field label="Role" hint={`Default permissions: ${(data.roleDefaults[f.staffRole] ?? []).join(', ')}`}><Select value={f.staffRole} onChange={(e) => setF({ ...f, staffRole: e.target.value })} options={ROLES.map((r) => ({ value: r, label: humanize(r) }))} /></Field>
          <Button className="w-full" busy={busy} onClick={() => run(async () => { await post(`/businesses/${id}/staff`, f); setOpen(false); reload(); }, 'Staff member added')}>Create account</Button>
        </div>
      </Modal>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={`Permissions – ${edit?.fullName}`}>
        {edit && <div className="space-y-3">
          <Field label="Role"><Select value={edit.staffRole} onChange={(e) => setEdit({ ...edit, staffRole: e.target.value })} options={ROLES.map((r) => ({ value: r, label: humanize(r) }))} /></Field>
          {Object.entries(data.catalogue).map(([p, d]) => <label key={p} className="flex items-start gap-2 text-sm"><input type="checkbox" checked={edit.permissions.includes(p)} onChange={() => togglePerm(p)} className="mt-1 accent-[#6B3A1E]" /><span><b>{p}</b> — {d as string}</span></label>)}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Active</label>
          <Button className="w-full" busy={busy} onClick={() => run(async () => { await patch(`/businesses/${id}/staff/${edit.id}`, { staffRole: edit.staffRole, permissions: edit.permissions, active: edit.active }); setEdit(null); reload(); }, 'Saved')}>Save</Button>
        </div>}
      </Modal>
    </>
  );
}
