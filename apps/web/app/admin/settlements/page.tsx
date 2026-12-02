'use client';
import { useState } from 'react';
import { Badge, Button, Card, Field, Input, Loading, Modal, Notice, PageHeader, Table } from '@/components/ui';
import { post } from '@/lib/api';
import { date, dateTime, money } from '@/lib/format';
import { useAction, useApi } from '@/lib/hooks';

export default function Settlements() {
  const { data, reload } = useApi('/admin/settlements');
  const { busy, run } = useAction();
  const [pay, setPay] = useState<any>(null);
  const [f, setF] = useState({ payoutReference: '', payoutMethod: 'Bank transfer' });
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader title="Settlement management" action={<Button busy={busy} onClick={() => run(async () => { const r = await post('/admin/settlements/generate', {}); reload(); return r; }, 'Settlements generated for all businesses with unsettled sales')}>Generate settlements</Button>} />
      <Notice>Net payable comes from the double-entry ledger (sales − commission − provider fees − refunds). A different administrator must approve before payout (four-eyes rule). Payout details must be verified first.</Notice>
      <Card title="Unsettled balances" className="mt-4"><Table rows={data.balances} empty="No balances due" columns={[{ key: 'name', label: 'Business' }, { key: 'currency', label: 'Currency' }, { key: 'p', label: 'Payable', render: (b: any) => money(b.payable_minor, b.currency) }, { key: 'r', label: 'In settlements', render: (b: any) => money(b.reserved_minor, b.currency) }]} /></Card>
      <Card title="Settlements" className="mt-6" pad={false}><div className="p-2"><Table rows={data.settlements} empty="None yet" columns={[
        { key: 'n', label: 'Settlement', render: (s: any) => <><div className="font-mono text-xs">{s.s.settlementNumber}</div><div className="text-xs text-ink/50">{s.business}</div></> },
        { key: 'p', label: 'Period', render: (s: any) => `${date(s.s.periodStart)} – ${date(s.s.periodEnd)}` }, { key: 'g', label: 'Sales', render: (s: any) => money(s.s.grossMinor, s.s.currency) },
        { key: 'c', label: 'Commission', render: (s: any) => money(s.s.commissionMinor, s.s.currency) }, { key: 'r', label: 'Refunds', render: (s: any) => money(s.s.refundMinor, s.s.currency) },
        { key: 'net', label: 'Net', render: (s: any) => <b>{money(s.s.netMinor, s.s.currency)}</b> },
        { key: 'st', label: 'Status', render: (s: any) => <><Badge status={s.s.status} />{s.s.paidAt && <div className="text-xs text-ink/50">{dateTime(s.s.paidAt)} · {s.s.payoutReference}</div>}</> },
        { key: 'a', label: '', render: (s: any) => <div className="flex flex-wrap gap-1">
          {s.s.status === 'draft' && <Button className="px-2 py-1 text-xs" busy={busy} onClick={() => run(async () => { await post(`/admin/settlements/${s.s.id}/approve`); reload(); }, 'Approved')}>Approve</Button>}
          {s.s.status === 'approved' && <Button className="px-2 py-1 text-xs" onClick={() => setPay(s)}>Record payout</Button>}
          {['draft', 'approved'].includes(s.s.status) && <Button variant="secondary" className="px-2 py-1 text-xs" onClick={() => confirm('Cancel settlement?') && run(async () => { await post(`/admin/settlements/${s.s.id}/cancel`); reload(); })}>Cancel</Button>}
          <a className="link text-xs" href={`/api/settlements/${s.s.id}/statement.csv`}>CSV</a>
        </div> },
      ]} /></div></Card>
      <Modal open={!!pay} onClose={() => setPay(null)} title={`Record payout – ${pay?.business}`}>
        {pay && <div className="space-y-4"><p>Amount: <b>{money(pay.s.netMinor, pay.s.currency)}</b></p>
          <Field label="Payout reference (bank / mobile-money transaction ID)"><Input value={f.payoutReference} onChange={(e) => setF({ ...f, payoutReference: e.target.value })} /></Field>
          <Field label="Method"><Input value={f.payoutMethod} onChange={(e) => setF({ ...f, payoutMethod: e.target.value })} /></Field>
          <Button className="w-full" busy={busy} disabled={f.payoutReference.length < 3} onClick={() => run(async () => { await post(`/admin/settlements/${pay.s.id}/pay`, f); setPay(null); reload(); }, 'Payout recorded and posted to the ledger')}>Confirm payout</Button></div>}
      </Modal>
    </>
  );
}
