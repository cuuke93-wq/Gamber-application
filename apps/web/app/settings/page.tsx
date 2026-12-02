'use client';
import Link from 'next/link';
import { useState } from 'react';
import { RoleShell } from '@/components/role-shells';
import { Badge, Button, Card, Field, Input, KV, Loading, Notice, PageHeader } from '@/components/ui';
import { post } from '@/lib/api';
import { humanize } from '@/lib/format';
import { useAction, useAuth, useRequireAuth } from '@/lib/hooks';

export default function Settings() {
  const { ready } = useRequireAuth();
  const { me, refresh } = useAuth();
  const { busy, run } = useAction();
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [pin, setPin] = useState({ password: '', pin: '' });
  const [totp, setTotp] = useState<any>(null);
  const [code, setCode] = useState('');
  const [disablePw, setDisablePw] = useState('');
  const [verifyCodes, setVerifyCodes] = useState<Record<string, string>>({});
  const [devCodes, setDevCodes] = useState<Record<string, string>>({});
  if (!ready || !me) return <Loading />;

  return (
    <RoleShell>
      <PageHeader title="Profile & settings" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Profile">
          <KV items={[['Name', me.fullName], ['Account type', humanize(me.accountType)], ['Email', <span key="e">{me.email} {me.emailVerified ? <Badge status="verified" /> : <Badge status="pending">Unverified</Badge>}</span>], ['Phone', <span key="p">{me.phone} {me.phoneVerified ? <Badge status="verified" /> : <Badge status="pending">Unverified</Badge>}</span>], ...(me.member ? [['Member ID', me.member.memberNumber ?? '—'] as [string, string], ['Membership', humanize(me.member.level ?? me.member.applicationStatus)] as [string, string]] : [])]} />
          {me.member && <Link href="/member/application" className="link mt-4 inline-block text-sm">View membership application →</Link>}
          {(['email', 'phone'] as const).filter((p) => !(p === 'email' ? me.emailVerified : me.phoneVerified)).map((p) => (
            <div key={p} className="mt-4 flex flex-wrap items-end gap-2">
              <Field label={`Verify ${p}`} hint={devCodes[p] ? `Development code: ${devCodes[p]}` : undefined}><Input value={verifyCodes[p] ?? ''} maxLength={6} onChange={(e) => setVerifyCodes({ ...verifyCodes, [p]: e.target.value })} placeholder="6-digit code" /></Field>
              <Button variant="secondary" onClick={() => run(async () => { const r = await post('/auth/verify/resend', { purpose: p }); if (r.devCode) setDevCodes({ ...devCodes, [p]: r.devCode }); }, 'Code sent')}>Send code</Button>
              <Button disabled={!verifyCodes[p]} onClick={() => run(async () => { await post('/auth/verify', { purpose: p, code: verifyCodes[p] }); await refresh(); }, 'Verified')}>Verify</Button>
            </div>
          ))}
        </Card>

        <Card title="Payment PIN">
          <p className="mb-4 text-sm text-ink/65">Your 4–6 digit PIN authorises every GAMBER payment. Never share it — GAMBER staff will never ask for it.</p>
          {me.hasPin && <div className="mb-3"><Badge status="active">PIN is set</Badge></div>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Account password"><Input type="password" value={pin.password} onChange={(e) => setPin({ ...pin, password: e.target.value })} /></Field>
            <Field label={me.hasPin ? 'New PIN' : 'PIN'}><Input type="password" inputMode="numeric" maxLength={6} value={pin.pin} onChange={(e) => setPin({ ...pin, pin: e.target.value.replace(/\D/g, '') })} /></Field>
          </div>
          <Button className="mt-4" busy={busy} disabled={pin.pin.length < 4 || !pin.password} onClick={() => run(async () => { await post('/auth/pin', pin); setPin({ password: '', pin: '' }); await refresh(); }, 'PIN saved')}>{me.hasPin ? 'Change PIN' : 'Set PIN'}</Button>
        </Card>

        <Card title="Password">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Current password"><Input type="password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
            <Field label="New password" hint="8+ characters, letters and numbers"><Input type="password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
          </div>
          <Button className="mt-4" busy={busy} onClick={() => run(async () => { await post('/auth/password/change', pw); setPw({ currentPassword: '', newPassword: '' }); }, 'Password changed')}>Change password</Button>
        </Card>

        <Card title="Two-factor authentication">
          {me.totpEnabled ? (
            <>
              <Notice tone="success">Two-factor authentication is on.</Notice>
              <div className="mt-4 flex items-end gap-2"><Field label="Password to disable"><Input type="password" value={disablePw} onChange={(e) => setDisablePw(e.target.value)} /></Field><Button variant="danger" onClick={() => run(async () => { await post('/auth/2fa/disable', { password: disablePw }); await refresh(); }, '2FA disabled')}>Disable</Button></div>
            </>
          ) : totp ? (
            <div className="space-y-3">
              <p className="text-sm">Add this key to Google Authenticator, Authy or a similar app, then enter the 6-digit code.</p>
              <div className="rounded-xl bg-chalk p-3 font-mono text-sm break-all dark:bg-white/5">{totp.secret}</div>
              <div className="flex items-end gap-2"><Field label="Code"><Input maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></Field><Button onClick={() => run(async () => { await post('/auth/2fa/enable', { code }); setTotp(null); await refresh(); }, '2FA enabled')}>Enable</Button></div>
            </div>
          ) : (
            <>
              <p className="text-sm text-ink/65">Recommended for business owners and administrators.</p>
              <Button className="mt-4" variant="secondary" onClick={() => run(async () => setTotp(await post('/auth/2fa/setup')))}>Set up 2FA</Button>
            </>
          )}
        </Card>
      </div>
    </RoleShell>
  );
}
