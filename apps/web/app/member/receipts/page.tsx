'use client';
import Link from 'next/link';
import { Card, PageHeader, Table } from '@/components/ui';
import { dateTime, money } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function Receipts() {
  const { data } = useApi('/receipts');
  return (
    <>
      <PageHeader title="Digital receipts" subtitle="Every completed GAMBER payment has a receipt you can view and download." />
      <Card pad={false}><div className="p-2">
        <Table rows={data} empty="No receipts yet" onRow={(r: any) => (window.location.href = `/member/receipts/${r.receiptNumber}`)} columns={[
          { key: 'n', label: 'Receipt', render: (r: any) => <Link className="link font-mono text-xs" href={`/member/receipts/${r.receiptNumber}`}>{r.receiptNumber}</Link> },
          { key: 'b', label: 'Business', render: (r: any) => r.data.business.name },
          { key: 'd', label: 'Date', render: (r: any) => dateTime(r.data.paidAt) },
          { key: 's', label: 'Saved', render: (r: any) => <span className="text-success">{money(r.data.discountMinor, r.data.currency)}</span> },
          { key: 'f', label: 'Paid', render: (r: any) => <b>{money(r.data.finalMinor, r.data.currency)}</b> },
        ]} />
      </div></Card>
    </>
  );
}
