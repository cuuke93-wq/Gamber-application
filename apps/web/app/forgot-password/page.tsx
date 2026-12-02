'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Logo } from '@/components/brand';
import { Button, Field, Input, Notice } from '@/components/ui';
import { post } from '@/lib/api';
import { useAction } from '@/lib/hooks';

export default function ForgotPassword() {
  const { busy, run } = useAction();
  const [identifier, setIdentifier] = useState('');
  const [sent, setSent] = useState<any>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  return (
    <div className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-5">
      <Link href="/" className="mb-8"><Logo size={34} /></Link>
      <h1 className="font-display text-3xl font-bold">Reset password</h1>
      <div className="mt-6 space-y-4">
        {done ? <Notice tone="success">Password updated. <Link href="/login" className="link">Sign in</Link></Notice> : !sent ? (
          <>
            <Field label="Email or phone"><Input value={identifier} onChange={(e) => setIdentifier(e.target.value)} /></Field>
            <Button busy={busy} className="w-full" onClick={() => run(async () => setSent(await post('/auth/password/forgot', { identifier })))}>Send reset code</Button>
          </>
        ) : (
          <>
            <Notice>If an account exists, a code was sent.{sent.devCode && <> Development code: <b>{sent.devCode}</b></>}</Notice>
            <Field label="Code"><Input value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} /></Field>
            <Field label="New password" hint="8+ characters with letters and numbers"><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            <Button busy={busy} className="w-full" onClick={() => run(async () => { await post('/auth/password/reset', { identifier, code, password }); setDone(true); })}>Set new password</Button>
          </>
        )}
      </div>
    </div>
  );
}
