'use client';
import { useEffect, useState } from 'react';
import { Button, Card, Field, Input, Loading, PageHeader, Select } from '@/components/ui';
import { api, patch } from '@/lib/api';
import { useAction, useApi } from '@/lib/hooks';

export default function SystemSettings() {
  const { data, reload } = useApi('/admin/settings');
  const jobs = useApi('/admin/jobs');
  const { busy, run } = useAction();
  const [s, setS] = useState<any>(null);
  useEffect(() => { if (data) setS({ ...data.settings }); }, [data]);
  if (!s) return <Loading />;
  const num = (k: string, label: string, hint?: string, scale = 1) => <Field label={label} hint={hint}><Input value={s[k] / scale} onChange={(e) => setS({ ...s, [k]: Math.round(Number(e.target.value) * scale) })} /></Field>;
  return (
    <>
      <PageHeader title="System settings" action={<Button busy={busy} onClick={() => run(async () => { await patch('/admin/settings', s); reload(); }, 'Settings saved')}>Save all</Button>} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Membership & VIP"><div className="grid gap-3 sm:grid-cols-2">
          {num('vip_threshold_usd_minor', 'VIP monthly threshold (USD)', undefined, 100)}
          {num('standard_membership_fee_usd_minor', 'Standard membership fee (USD)', '0 = free', 100)}
          <Field label="VIP approval policy"><Select value={s.vip_approval_policy} onChange={(e) => setS({ ...s, vip_approval_policy: e.target.value })} options={[{ value: 'auto', label: 'Automatic upgrade' }, { value: 'manual', label: 'Admin approval' }]} /></Field>
          <Field label="VIP validity"><Select value={s.vip_validity_policy} onChange={(e) => setS({ ...s, vip_validity_policy: e.target.value })} options={[{ value: 'permanent', label: 'Permanent' }, { value: 'annual', label: 'Annual' }, { value: 'monthly', label: 'Monthly re-qualification' }]} /></Field>
        </div></Card>
        <Card title="Discounts & commission"><div className="grid gap-3 sm:grid-cols-2">
          <Field label="Allow discount stacking"><Select value={String(s.allow_discount_stacking)} onChange={(e) => setS({ ...s, allow_discount_stacking: e.target.value === 'true' })} options={[{ value: 'false', label: 'No (recommended)' }, { value: 'true', label: 'Yes, for stackable rules' }]} /></Field>
          {num('max_stacked_discount_bps', 'Max stacked discount (%)', undefined, 100)}
          {num('default_commission_bps', 'Default commission (%)', 'Used when no commission rule matches', 100)}
          {num('payment_intent_ttl_minutes', 'Payment window (minutes)')}
        </div></Card>
        <Card title="BNPL (VIP credit)"><div className="grid gap-3 sm:grid-cols-2">
          {num('bnpl_default_limit_usd_minor', 'Default limit (USD)', undefined, 100)}
          {num('bnpl_max_limit_usd_minor', 'Maximum limit (USD)', undefined, 100)}
          {num('bnpl_repayment_days', 'Repayment period (days)')}
          {num('bnpl_suspend_after_overdue_days', 'Suspend after overdue (days)')}
          <Field label="Agreement version" hint="Changing this requires members to accept the new agreement"><Input value={s.bnpl_agreement_version} onChange={(e) => setS({ ...s, bnpl_agreement_version: e.target.value })} /></Field>
        </div></Card>
        <Card title="Support & data"><div className="grid gap-3 sm:grid-cols-2">
          <Field label="Support email"><Input value={s.support_email} onChange={(e) => setS({ ...s, support_email: e.target.value })} /></Field>
          {num('data_retention_rejected_applications_days', 'Retain rejected applications (days)')}
        </div></Card>
        <Card title="Background jobs" className="lg:col-span-2">
          <p className="mb-3 text-sm text-ink/60">Jobs run automatically; run one manually here if needed.</p>
          <div className="flex flex-wrap gap-2">{(jobs.data ?? []).map((j: string) => <Button key={j} variant="secondary" busy={busy} onClick={() => run(async () => { const r = await api(`/admin/jobs/${j}/run`, { method: 'POST', body: {} }); return r; }, `${j} completed`)}>{j}</Button>)}</div>
        </Card>
      </div>
    </>
  );
}
