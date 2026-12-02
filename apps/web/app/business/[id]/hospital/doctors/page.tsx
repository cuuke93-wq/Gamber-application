'use client';
import { useState } from 'react';
import { useBusiness } from '@/components/role-shells';
import { Badge, Button, Card, FilePick, Field, Input, Loading, Modal, PageHeader, Select, Table, Tabs, Textarea } from '@/components/ui';
import { fileUrl, patch, post, put, upload } from '@/lib/api';
import { WEEKDAYS, money, toMajor } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function Doctors() {
  const { id, business } = useBusiness();
  const depts = useApi(`/businesses/${id}/departments`);
  const docs = useApi(`/businesses/${id}/doctors`);
  const { busy, run } = useAction();
  const [tab, setTab] = useState<'doctors' | 'departments'>('doctors');
  const [dept, setDept] = useState({ name: '', description: '' });
  const [edit, setEdit] = useState<any>(null);
  const [sched, setSched] = useState<any>(null);
  if (!depts.data || !docs.data || !business) return <Loading />;
  const deptName = (did: string) => depts.data.find((d: any) => d.id === did)?.name ?? '—';
  const openDoc = (d?: any) => setEdit(d ? { ...d, consultationFee: toMajor(d.consultationFeeMinor) } : { departmentId: depts.data[0]?.id ?? '', fullName: '', specialty: '', qualifications: '', experienceYears: 0, consultationFee: '', status: 'available', bio: '' });

  return (
    <>
      <PageHeader title="Departments & doctors" action={tab === 'doctors' ? <Button onClick={() => openDoc()} disabled={!depts.data.length}>Add doctor</Button> : undefined} />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'doctors', label: 'Doctors', count: docs.data.length }, { value: 'departments', label: 'Departments', count: depts.data.length }]} />
      {tab === 'departments' && (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Card pad={false}><div className="p-2"><Table rows={depts.data} columns={[{ key: 'name', label: 'Department' }, { key: 'description', label: 'Description' }, { key: 'a', label: 'Active', render: (d: any) => <button onClick={() => run(async () => { await patch(`/businesses/${id}/departments/${d.id}`, { active: !d.active }); depts.reload(); })}><Badge status={d.active ? 'active' : 'inactive'} /></button> }]} /></div></Card>
          <Card title="Add department">
            <div className="space-y-3"><Field label="Name"><Input value={dept.name} onChange={(e) => setDept({ ...dept, name: e.target.value })} placeholder="e.g. Cardiology" /></Field><Field label="Description"><Textarea value={dept.description} onChange={(e) => setDept({ ...dept, description: e.target.value })} /></Field>
              <Button className="w-full" busy={busy} disabled={!dept.name} onClick={() => run(async () => { await post(`/businesses/${id}/departments`, { name: dept.name, description: dept.description || undefined }); setDept({ name: '', description: '' }); depts.reload(); }, 'Department added')}>Add</Button></div>
          </Card>
        </div>
      )}
      {tab === 'doctors' && (
        <Card pad={false}><div className="p-2"><Table rows={docs.data} empty="Add a department first, then add doctors." columns={[
          { key: 'p', label: '', render: (d: any) => d.photoFileId ? <img src={fileUrl(d.photoFileId)!} alt="" className="h-10 w-10 rounded-full object-cover" /> : <span className="flex h-10 w-10 items-center justify-center rounded-full bg-hide font-bold text-chalk">{d.queuePrefix}</span> },
          { key: 'n', label: 'Doctor', render: (d: any) => <><div className="font-medium">{d.fullName}</div><div className="text-xs text-ink/50">{d.specialty} · {deptName(d.departmentId)} · queue {d.queuePrefix}</div></> },
          { key: 'f', label: 'Fee', render: (d: any) => money(d.consultationFeeMinor, d.currency) },
          { key: 's', label: 'Schedule', render: (d: any) => d.schedules.length ? d.schedules.map((s: any) => `${WEEKDAYS[s.weekday].slice(0, 3)} ${s.startTime}-${s.endTime}`).join(', ') : <span className="text-danger">No schedule</span> },
          { key: 'st', label: 'Status', render: (d: any) => <Badge status={d.status} /> },
          { key: 'a', label: '', render: (d: any) => <div className="flex gap-2"><button className="link text-sm" onClick={() => openDoc(d)}>Edit</button><button className="link text-sm" onClick={() => setSched({ doctor: d, rows: d.schedules.map((s: any) => ({ weekday: s.weekday, startTime: s.startTime, endTime: s.endTime, slotMinutes: s.slotMinutes })) })}>Schedule</button></div> },
        ]} /></div></Card>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit doctor' : 'Register doctor'}>
        {edit && <div className="space-y-3">
          <Field label="Full name"><Input value={edit.fullName} onChange={(e) => setEdit({ ...edit, fullName: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Department"><Select value={edit.departmentId} onChange={(e) => setEdit({ ...edit, departmentId: e.target.value })} options={depts.data.map((d: any) => ({ value: d.id, label: d.name }))} /></Field>
            <Field label="Specialty"><Input value={edit.specialty} onChange={(e) => setEdit({ ...edit, specialty: e.target.value })} /></Field>
            <Field label="Qualifications"><Input value={edit.qualifications ?? ''} onChange={(e) => setEdit({ ...edit, qualifications: e.target.value })} /></Field>
            <Field label="Experience (years)"><Input type="number" value={edit.experienceYears} onChange={(e) => setEdit({ ...edit, experienceYears: e.target.value })} /></Field>
            <Field label={`Consultation fee (${business.currency})`}><Input value={edit.consultationFee} onChange={(e) => setEdit({ ...edit, consultationFee: e.target.value })} /></Field>
            <Field label="Availability"><Select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })} options={[{ value: 'available', label: 'Available' }, { value: 'unavailable', label: 'Unavailable' }, { value: 'on_leave', label: 'On leave' }]} /></Field>
          </div>
          <Field label="Bio"><Textarea value={edit.bio ?? ''} onChange={(e) => setEdit({ ...edit, bio: e.target.value })} /></Field>
          {edit.id && <FilePick label="Photograph" onFile={(f) => run(async () => { await upload(`/businesses/${id}/doctors/${edit.id}/photo`, f); docs.reload(); }, 'Photo uploaded')} busy={busy} />}
          <Button className="w-full" busy={busy} onClick={() => run(async () => {
            const body = { departmentId: edit.departmentId, fullName: edit.fullName, specialty: edit.specialty, qualifications: edit.qualifications || undefined, experienceYears: Number(edit.experienceYears), consultationFee: edit.consultationFee, status: edit.status, bio: edit.bio || undefined };
            if (edit.id) await patch(`/businesses/${id}/doctors/${edit.id}`, body); else await post(`/businesses/${id}/doctors`, body);
            setEdit(null); docs.reload();
          }, 'Saved')}>Save</Button>
        </div>}
      </Modal>
      <Modal open={!!sched} onClose={() => setSched(null)} title={`Schedule – ${sched?.doctor.fullName}`} wide>
        {sched && <div className="space-y-3">
          {sched.rows.map((r: any, i: number) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_1fr_1fr_auto] items-end gap-2">
              <Field label="Day"><Select value={String(r.weekday)} onChange={(e) => { const rows = [...sched.rows]; rows[i] = { ...r, weekday: Number(e.target.value) }; setSched({ ...sched, rows }); }} options={WEEKDAYS.map((d, n) => ({ value: String(n), label: d }))} /></Field>
              <Field label="Start"><Input type="time" value={r.startTime} onChange={(e) => { const rows = [...sched.rows]; rows[i] = { ...r, startTime: e.target.value }; setSched({ ...sched, rows }); }} /></Field>
              <Field label="End"><Input type="time" value={r.endTime} onChange={(e) => { const rows = [...sched.rows]; rows[i] = { ...r, endTime: e.target.value }; setSched({ ...sched, rows }); }} /></Field>
              <Field label="Slot (min)"><Input type="number" value={r.slotMinutes} onChange={(e) => { const rows = [...sched.rows]; rows[i] = { ...r, slotMinutes: Number(e.target.value) }; setSched({ ...sched, rows }); }} /></Field>
              <button className="pb-3 text-danger" onClick={() => setSched({ ...sched, rows: sched.rows.filter((_: any, n: number) => n !== i) })}>✕</button>
            </div>
          ))}
          <Button variant="secondary" onClick={() => setSched({ ...sched, rows: [...sched.rows, { weekday: 1, startTime: '09:00', endTime: '13:00', slotMinutes: 15 }] })}>+ Add session</Button>
          <p className="text-xs text-ink/55">Capacity per session = session length ÷ slot length (one patient per slot).</p>
          <Button className="w-full" busy={busy} onClick={() => run(async () => { await put(`/businesses/${id}/doctors/${sched.doctor.id}/schedules`, { schedules: sched.rows }); setSched(null); docs.reload(); }, 'Schedule saved')}>Save schedule</Button>
        </div>}
      </Modal>
    </>
  );
}
