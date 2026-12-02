'use client';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Logo } from '@/components/brand';
import { Button, Field, Input, Notice, useForm } from '@/components/ui';
import { post } from '@/lib/api';
import { useAction, useAuth } from '@/lib/hooks';

function RegisterForm() {
  const params = useSearchParams();
  const { refresh } = useAuth();
  const { busy, run } = useAction();
  const [type, setType] = useState<'member' | 'business_owner'>(params.get('type') === 'business' ? 'business_owner' : 'member');
  const { values: v, set } = useForm({ fullName: '', email: '', phone: '', password: '', confirm: '' });
  const [terms, setTerms] = useState(false);
  const [codes, setCodes] = useState<any>(null);
  const [phoneCode, setPhoneCode] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const mismatch = v.confirm && v.password !== v.confirm;
  const kind = ['hospital', 'hotel'].includes(params.get('kind') ?? '') ? params.get('kind') : null;
  const businessNext = `/business/register${kind ? `?kind=${kind}` : ''}`;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mismatch) return;
    run(async () => {
      const r = await post('/auth/register', { fullName: v.fullName, email: v.email, phone: v.phone, password: v.password, accountType: type, acceptTerms: terms, acceptPrivacy: terms });
      setCodes(r.verification);
      await refresh();
    });
  };
  const verify = () => run(async () => {
    if (phoneCode) await post('/auth/verify', { purpose: 'phone', code: phoneCode });
    if (emailCode) await post('/auth/verify', { purpose: 'email', code: emailCode });
    await refresh();
    window.location.href = type === 'member' ? '/member/application' : businessNext;
  }, 'Verified');

  if (codes) return (
    <div className="space-y-4">
      <Notice tone="success">Account created. Verify your phone and/or email to continue.</Notice>
      {(codes.phone.devCode || codes.email.devCode) && <Notice tone="warning">Development mode – no SMS/email provider is configured, so codes are shown here: phone <b>{codes.phone.devCode}</b>, email <b>{codes.email.devCode}</b>.</Notice>}
      <Field label="SMS code"><Input inputMode="numeric" maxLength={6} value={phoneCode} onChange={(e) => setPhoneCode(e.target.value)} /></Field>
      <Field label="Email code"><Input inputMode="numeric" maxLength={6} value={emailCode} onChange={(e) => setEmailCode(e.target.value)} /></Field>
      <Button busy={busy} onClick={verify} disabled={!phoneCode && !emailCode} className="w-full py-3">Verify &amp; continue</Button>
      <button onClick={() => (window.location.href = type === 'member' ? '/member/application' : businessNext)} className="btn-ghost w-full">Skip for now</button>
    </div>
  );

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-chalk-200/70 p-1 dark:bg-white/5">
        {([['member', 'I’m a member'], ['business_owner', 'I own a business']] as const).map(([t, l]) => (
          <button type="button" key={t} onClick={() => setType(t)} className={`rounded-lg py-2.5 text-sm font-semibold ${type === t ? 'bg-white text-hide shadow-sm dark:bg-ink-700 dark:text-acacia' : 'text-ink/60 dark:text-chalk/60'}`}>{l}</button>
        ))}
      </div>
      <Field label="Full legal name" hint="As shown on your passport or national ID"><Input value={v.fullName} onChange={set('fullName')} required minLength={3} /></Field>
      <Field label="Email address"><Input type="email" value={v.email} onChange={set('email')} required /></Field>
      <Field label="Mobile number" hint="Include country code, e.g. +252 61… or +254 7…"><Input type="tel" value={v.phone} onChange={set('phone')} required placeholder="+252" /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Password" hint="8+ characters with letters and numbers"><Input type="password" autoComplete="new-password" value={v.password} onChange={set('password')} required minLength={8} /></Field>
        <Field label="Confirm password" error={mismatch ? 'Passwords do not match' : undefined}><Input type="password" autoComplete="new-password" value={v.confirm} onChange={set('confirm')} required /></Field>
      </div>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} className="mt-1 accent-[#6B3A1E]" required />
        <span>I accept the <Link href="/terms" className="link" target="_blank">Terms &amp; Conditions</Link> and the <Link href="/privacy" className="link" target="_blank">Privacy Policy</Link>.</span>
      </label>
      <Button busy={busy} className="w-full py-3">Create account</Button>
    </form>
  );
}

export default function RegisterPage() {
  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-5 py-10">
      <Link href="/" className="mb-8"><Logo size={36} /></Link>
      <h1 className="font-display text-3xl font-bold">Join GAMBER</h1>
      <p className="mb-6 mt-1 text-ink/60 dark:text-chalk/60">Already have an account? <Link href="/login" className="link">Sign in</Link></p>
      <Suspense><RegisterForm /></Suspense>
    </div>
  );
}
