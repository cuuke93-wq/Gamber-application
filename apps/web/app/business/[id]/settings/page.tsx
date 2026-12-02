'use client';
import { useEffect, useState } from 'react';
import { useBusiness } from '@/components/role-shells';
import { Button, Card, Field, Input, Loading, Notice, PageHeader, Textarea } from '@/components/ui';
import { patch } from '@/lib/api';
import { useAction, useApi } from '@/lib/hooks';

export default function BusinessSettings() {
  const { id, business } = useBusiness();
  const { data: b, reload } = useApi(`/businesses/${id}/manage`);
  const { busy, run } = useAction();
  const [f, setF] = useState<any>(null);
  const [fin, setFin] = useState({ bankName: '', accountHolder: '', accountNumber: '', paymentProviderDetails: '' });
  useEffect(() => { if (b) setF({ vipPrivileges: b.vipPrivileges ?? '', checkInTime: b.checkInTime ?? '', checkOutTime: b.checkOutTime ?? '', houseRules: b.houseRules ?? '', facilities: (b.facilities ?? []).join(', ') }); }, [b]);
  if (!b || !f || !business) return <Loading />;
  return (
    <>
      <PageHeader title="Business settings" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Member privileges & policies">
          <div className="space-y-4">
            <Field label="VIP privileges offered" hint="E.g. dedicated VIP desk, late checkout. Must not promise free treatment or medical priority."><Textarea value={f.vipPrivileges} onChange={(e) => setF({ ...f, vipPrivileges: e.target.value })} /></Field>
            {business.kind === 'hotel' && <>
              <div className="grid grid-cols-2 gap-3"><Field label="Check-in time"><Input type="time" value={f.checkInTime} onChange={(e) => setF({ ...f, checkInTime: e.target.value })} /></Field><Field label="Check-out time"><Input type="time" value={f.checkOutTime} onChange={(e) => setF({ ...f, checkOutTime: e.target.value })} /></Field></div>
              <Field label="Facilities (comma separated)"><Input value={f.facilities} onChange={(e) => setF({ ...f, facilities: e.target.value })} /></Field>
              <Field label="House rules"><Textarea value={f.houseRules} onChange={(e) => setF({ ...f, houseRules: e.target.value })} /></Field>
            </>}
            <Button busy={busy} onClick={() => run(async () => { await patch(`/businesses/${id}`, { vipPrivileges: f.vipPrivileges || undefined, ...(business.kind === 'hotel' ? { checkInTime: f.checkInTime || undefined, checkOutTime: f.checkOutTime || undefined, houseRules: f.houseRules || undefined, facilities: f.facilities.split(',').map((x: string) => x.trim()).filter(Boolean) } : {}) }); reload(); }, 'Saved')}>Save</Button>
          </div>
        </Card>
        <Card title="Settlement account">
          <p className="mb-3 text-sm">On file: {b.finance?.bankName ?? '—'} {b.finance?.accountNumber ?? ''} ({b.finance?.financialStatus})</p>
          <Notice tone="warning">Changing payout details pauses settlements until GAMBER re-verifies the account.</Notice>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="Bank name"><Input value={fin.bankName} onChange={(e) => setFin({ ...fin, bankName: e.target.value })} /></Field>
            <Field label="Account holder"><Input value={fin.accountHolder} onChange={(e) => setFin({ ...fin, accountHolder: e.target.value })} /></Field>
            <Field label="Account number"><Input value={fin.accountNumber} onChange={(e) => setFin({ ...fin, accountNumber: e.target.value })} /></Field>
            <Field label="Mobile-money merchant"><Input value={fin.paymentProviderDetails} onChange={(e) => setFin({ ...fin, paymentProviderDetails: e.target.value })} /></Field>
          </div>
          <Button className="mt-4" variant="secondary" busy={busy} disabled={!fin.accountNumber && !fin.paymentProviderDetails} onClick={() => run(async () => { await patch(`/businesses/${id}`, { finance: fin }); reload(); }, 'Submitted for verification')}>Update payout details</Button>
        </Card>
      </div>
    </>
  );
}
