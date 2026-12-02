'use client';
import { useState } from 'react';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Table } from '@/components/ui';
import { patch, post } from '@/lib/api';
import { useAction, useApi } from '@/lib/hooks';

export default function Roles() {
  const { data, reload } = useApi('/admin/roles');
  const { busy, run } = useAction();
  const [edit, setEdit] = useState<any>(null);
  const [admin, setAdmin] = useState<any>(null);
  if (!data) return <Loading />;
  const roleName = (id: string) => data.roles.find((r: any) => r.id === id)?.name;
  const admins = Object.values(data.admins.reduce((acc: any, a: any) => { (acc[a.userId] ??= { ...a, roles: [] }).roles.push(a.roleId); return acc; }, {})) as any[];
  return (
    <>
      <PageHeader title="Administrator roles & permissions" action={<><Button variant="secondary" onClick={() => setEdit({ code: '', name: '', description: '', permissions: [] })}>New role</Button><Button onClick={() => setAdmin({ fullName: '', email: '', phone: '', temporaryPassword: '', roleIds: [] })}>Add administrator</Button></>} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Roles"><Table rows={data.roles} columns={[{ key: 'name', label: 'Role', render: (r: any) => <><div className="font-medium">{r.name}</div><div className="text-xs text-ink/50">{r.description}</div></> }, { key: 'p', label: 'Permissions', render: (r: any) => r.code === 'super_admin' ? 'All' : r.permissions.length }, { key: 'e', label: '', render: (r: any) => r.code !== 'super_admin' && <button className="link text-sm" onClick={() => setEdit({ ...r })}>Edit</button> }]} /></Card>
        <Card title="Administrators"><Table rows={admins} columns={[{ key: 'n', label: 'Name', render: (a: any) => <>{a.fullName}<div className="text-xs text-ink/50">{a.email}</div></> }, { key: 'r', label: 'Roles', render: (a: any) => a.roles.map(roleName).join(', ') }, { key: 's', label: 'Status', render: (a: any) => <Badge status={a.status} /> }]} /></Card>
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Edit ${edit.name}` : 'New role'} wide>
        {edit && <div className="space-y-3">
          {!edit.id && <div className="grid grid-cols-2 gap-2"><Field label="Code"><Input value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value })} placeholder="e.g. city_manager" /></Field><Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field></div>}
          <div className="grid gap-1 sm:grid-cols-2">{Object.entries(data.permissions).map(([p, d]) => <label key={p} className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={edit.permissions.includes(p)} onChange={() => setEdit({ ...edit, permissions: edit.permissions.includes(p) ? edit.permissions.filter((x: string) => x !== p) : [...edit.permissions, p] })} /><span><b>{p}</b><br /><span className="text-xs text-ink/60">{d as string}</span></span></label>)}</div>
          <Button className="w-full" busy={busy} onClick={() => run(async () => { if (edit.id) await patch(`/admin/roles/${edit.id}`, { permissions: edit.permissions }); else await post('/admin/roles', edit); setEdit(null); reload(); }, 'Role saved')}>Save</Button>
        </div>}
      </Modal>
      <Modal open={!!admin} onClose={() => setAdmin(null)} title="Add administrator">
        {admin && <div className="space-y-3">
          <Field label="Full name"><Input value={admin.fullName} onChange={(e) => setAdmin({ ...admin, fullName: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-2"><Field label="Email"><Input value={admin.email} onChange={(e) => setAdmin({ ...admin, email: e.target.value })} /></Field><Field label="Phone"><Input value={admin.phone} onChange={(e) => setAdmin({ ...admin, phone: e.target.value })} /></Field></div>
          <Field label="Temporary password (10+ chars)"><Input value={admin.temporaryPassword} onChange={(e) => setAdmin({ ...admin, temporaryPassword: e.target.value })} /></Field>
          <div className="space-y-1">{data.roles.map((r: any) => <label key={r.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={admin.roleIds.includes(r.id)} onChange={() => setAdmin({ ...admin, roleIds: admin.roleIds.includes(r.id) ? admin.roleIds.filter((x: string) => x !== r.id) : [...admin.roleIds, r.id] })} />{r.name}</label>)}</div>
          <Button className="w-full" busy={busy} onClick={() => run(async () => { await post('/admin/administrators', admin); setAdmin(null); reload(); }, 'Administrator created')}>Create</Button>
        </div>}
      </Modal>
    </>
  );
}
