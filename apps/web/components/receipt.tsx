'use client';
import { LogoMark } from './brand';
import { Badge, ErrorBox, Loading } from './ui';
import { dateTime, humanize, money, pct, usd } from '@/lib/format';
import { useApi } from '@/lib/hooks';

/** Printable GAMBER digital receipt (download via the browser's "Save as PDF"). */
export function ReceiptView({ number }: { number: string }) {
  const { data: r, error } = useApi(`/receipts/${number}`);
  if (error) return <ErrorBox error={error} />;
  if (!r) return <Loading />;
  const d = r.data;
  const row = (k: string, v: React.ReactNode, strong?: boolean) => <div className={`flex justify-between py-1.5 ${strong ? 'font-display text-xl font-bold' : ''}`}><span className={strong ? '' : 'text-ink/60'}>{k}</span><span>{v}</span></div>;
  return (
    <div className="mx-auto max-w-md">
      <div className="no-print mb-4 flex justify-end gap-2"><button className="btn-secondary" onClick={() => window.print()}>Download / print</button></div>
      <div className="overflow-hidden rounded-3xl bg-white text-ink shadow-xl ring-1 ring-black/5">
        <div className="flex items-center justify-between bg-hide px-6 py-5 text-chalk">
          <div className="flex items-center gap-2"><LogoMark size={36} variant="reversed" /><span className="wordmark text-xl">GAMBER</span></div>
          <span className="text-sm uppercase tracking-widest text-acacia">Receipt</span>
        </div>
        <div className="px-6 py-5">
          {d.sandbox && <div className="mb-3 rounded-lg bg-sky-700/10 px-3 py-1.5 text-center text-xs font-bold text-sky-900">SANDBOX TRANSACTION — NO REAL MONEY MOVED</div>}
          <div className="text-center"><div className="font-display text-lg font-bold">{d.business.name}</div><div className="text-xs text-ink/55">{d.business.address}</div></div>
          <div className="my-4 border-t border-dashed border-ink/20" />
          {row('Transaction ID', <span className="font-mono text-sm">{d.transactionId}</span>)}
          {row('Receipt no.', <span className="font-mono text-sm">{d.receiptNumber}</span>)}
          {row('Member ID', d.memberId ?? '—')}
          {row('Date & time', dateTime(d.paidAt))}
          {row('Description', <span className="max-w-[60%] text-right">{d.description}</span>)}
          <div className="my-3 border-t border-dashed border-ink/20" />
          {row('Original amount', money(d.originalMinor, d.currency))}
          {row(`Discount${d.membershipLevel ? ` (${humanize(d.membershipLevel)} ${pct(d.discountBps)})` : ''}`, <span className="text-success">−{money(d.discountMinor, d.currency)}</span>)}
          {row('Amount paid', money(d.finalMinor, d.currency), true)}
          {d.currency !== 'USD' && row('USD equivalent', `${usd(d.amountUsdMinor)} @ ${Number(d.fxRate).toPrecision(6)}`)}
          <div className="my-3 border-t border-dashed border-ink/20" />
          {row('Currency', d.currency)}
          {row('Payment method', d.paymentMethod)}
          {row('Status', <Badge status={r.currentStatus}>{r.currentStatus === 'succeeded' ? 'PAID' : humanize(r.currentStatus)}</Badge>)}
          {r.refundedMinor > 0 && row('Refunded', money(r.refundedMinor, d.currency))}
        </div>
        <div className="bg-chalk px-6 py-3 text-center text-xs text-ink/55">Thank you for shopping with GAMBER · SHOP • SAVE • ENJOY</div>
      </div>
    </div>
  );
}
