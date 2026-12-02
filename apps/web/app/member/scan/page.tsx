'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, Field, Input, Notice, PageHeader, Textarea } from '@/components/ui';
import { LogoMark } from '@/components/brand';
import { post } from '@/lib/api';
import { pct } from '@/lib/format';
import { useAction } from '@/lib/hooks';

export default function ScanPage() {
  const router = useRouter();
  const { busy, run } = useAction();
  const [scanning, setScanning] = useState(false);
  const [camError, setCamError] = useState('');
  const [manual, setManual] = useState('');
  const [business, setBusiness] = useState<any>(null);
  const [payload, setPayload] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const scanner = useRef<any>(null);
  const handled = useRef(false);

  const stop = async () => { try { await scanner.current?.stop(); } catch {} scanner.current = null; setScanning(false); };
  useEffect(() => () => { stop(); }, []);

  const handle = (text: string) => run(async () => {
    const r = await post('/qr/resolve', { payload: text.trim() });
    if (r.type === 'payment') router.push(`/member/pay/${r.intent.reference}`);
    else { setPayload(text.trim()); setBusiness(r); }
  });

  const startCamera = async () => {
    setCamError(''); handled.current = false;
    const { Html5Qrcode } = await import('html5-qrcode');
    setScanning(true);
    await new Promise((r) => setTimeout(r, 50));
    const s = new Html5Qrcode('qr-reader');
    scanner.current = s;
    s.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 240, height: 240 } }, async (text: string) => {
      if (handled.current) return;
      handled.current = true;
      await stop();
      await handle(text);
    }, () => {}).catch((e: any) => { setCamError(`Camera unavailable: ${e?.message ?? e}. Paste the code or upload a photo instead.`); setScanning(false); });
  };

  const fromImage = async (file: File) => {
    const { Html5Qrcode } = await import('html5-qrcode');
    const s = new Html5Qrcode('qr-file');
    try { await handle(await s.scanFile(file, false)); } catch { setCamError('No GAMBER QR code found in that image.'); } finally { s.clear(); }
  };

  if (business) {
    const b = business.business;
    const amt = Number(amount);
    const est = amt > 0 ? amt * (1 - business.discountBps / 10000) : 0;
    return (
      <>
        <PageHeader title="Pay business" back="/member/scan" />
        <Card>
          <div className="flex items-center gap-4"><LogoMark size={56} /><div><div className="font-display text-xl font-bold">{b.name} <span className="text-success">✓</span></div><div className="text-sm text-ink/60">{b.address}, {b.city} · Verified GAMBER business</div></div></div>
          <div className="mt-6 space-y-4">
            <Field label={`Amount (${b.currency})`} hint="Enter the amount shown by the cashier. The business must confirm it before you can pay."><Input inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} className="!text-2xl font-bold" placeholder="0.00" /></Field>
            <Field label="Note (optional)"><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            {amt > 0 && <Notice tone="success">Your {business.memberLevel?.toUpperCase()} discount ({pct(business.discountBps)}) brings this to about {b.currency} {est.toFixed(2)}. GAMBER confirms the exact amount.</Notice>}
            <Button className="w-full py-3" busy={busy} disabled={!(amt > 0)} onClick={() => run(async () => { const i = await post('/qr/static/intents', { payload, amount, note: note || undefined }); router.push(`/member/pay/${i.reference}`); })}>Send to cashier for confirmation</Button>
          </div>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Scan & pay" subtitle="Scan the GAMBER QR code at the till or the payment code the cashier shows you." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <div id="qr-reader" className={`mx-auto aspect-square w-full max-w-sm overflow-hidden rounded-2xl bg-ink ${scanning ? '' : 'hidden'}`} />
          {!scanning && (
            <div className="flex aspect-square w-full flex-col items-center justify-center rounded-2xl bg-ink text-chalk">
              <div className="relative h-48 w-48 rounded-3xl border-4 border-acacia/70"><div className="absolute inset-x-6 top-1/2 h-0.5 animate-pulse bg-acacia" /></div>
              <Button className="mt-6" onClick={startCamera}>Open camera</Button>
            </div>
          )}
          {scanning && <Button variant="secondary" className="mt-4 w-full" onClick={stop}>Stop camera</Button>}
          {camError && <div className="mt-4"><Notice tone="warning">{camError}</Notice></div>}
          <div id="qr-file" className="hidden" />
        </Card>
        <Card title="Other options">
          <Field label="Upload a photo of the QR code"><input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && fromImage(e.target.files[0])} className="text-sm" /></Field>
          <div className="my-5 text-center text-xs uppercase tracking-widest text-ink/40">or</div>
          <Field label="Paste a GAMBER code" hint="Starts with GAMBER:B: (business) or GAMBER:P: (payment request)"><Textarea rows={3} value={manual} onChange={(e) => setManual(e.target.value)} /></Field>
          <Button className="mt-3 w-full" busy={busy} disabled={!manual.trim()} onClick={() => handle(manual)}>Continue</Button>
        </Card>
      </div>
    </>
  );
}
