'use client';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Logo } from '@/components/brand';
import { Button, Field, Input, Notice } from '@/components/ui';
import { api, post } from '@/lib/api';
import { homeFor, useAction, useAuth, useEnvironment } from '@/lib/hooks';

function LoginForm() {
  const params = useSearchParams();
  const { refresh } = useAuth();
  const { busy, run } = useAction();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [mfa, setMfa] = useState(false);
  const [code, setCode] = useState('');

  const finish = async () => {
    await refresh();
    const me = await api('/auth/me');
    // Only same-site paths: rejects absolute URLs, protocol-relative "//host" and backslash tricks (open-redirect protection).
    const next = params.get('next');
    window.location.href = next && /^\/(?![\/\\])/.test(next) ? next : homeFor(me);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (mfa) { await post('/auth/2fa/verify', { code }); return finish(); }
      const r = await post('/auth/login', { identifier, password });
      if (r.mfaRequired) setMfa(true); else await finish();
    });
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      {!mfa ? (
        <>
          <Field label="Email or phone number"><Input autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required /></Field>
          <Field label="Password"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
          <div className="text-right"><Link href="/forgot-password" className="link text-sm">Forgot password?</Link></div>
        </>
      ) : (
        <Field label="Authentication code" hint="Enter the 6-digit code from your authenticator app."><Input inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} autoFocus required /></Field>
      )}
      <Button busy={busy} className="w-full py-3">{mfa ? 'Verify' : 'Sign in'}</Button>
    </form>
  );
}

export default function LoginPage() {
  const env = useEnvironment();
  return (
    <div className="grid min-h-screen md:grid-cols-2">
      <div className="hidden flex-col justify-between bg-hide p-12 text-chalk md:flex" style={{ background: 'linear-gradient(160deg,#6B3A1E,#2a1d15)' }}>
        <Link href="/"><Logo size={40} reversed /></Link>
        <div>
          <p className="font-display text-5xl font-bold leading-tight">Welcome back.</p>
          <p className="mt-4 max-w-md text-lg text-chalk/80">Members, business owners, staff and administrators all sign in here.</p>
        </div>
        <div className="flex items-center gap-3 text-sm text-chalk/70"><span className="h-0.5 w-10 bg-acacia" />SHOP • SAVE • ENJOY</div>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <Link href="/" className="mb-8 inline-block md:hidden"><Logo size={36} /></Link>
          <h1 className="font-display text-3xl font-bold">Sign in</h1>
          <p className="mb-6 mt-1 text-ink/60 dark:text-chalk/60">New to GAMBER? <Link href="/register" className="link">Create an account</Link></p>
          <Suspense><LoginForm /></Suspense>
          {env?.demo && (
            <div className="mt-6"><Notice>Demo accounts use password <b>Demo#Gamber2026</b> (e.g. amina@demo.gamber.app, hassan@demo.gamber.app, owner.garowe@demo.gamber.app). </Notice></div>
          )}
        </div>
      </div>
    </div>
  );
}
