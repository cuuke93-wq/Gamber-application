'use client';
/** Building blocks for the public website: heroes, sections, step lists, CTAs and the enquiry form (POST /public/inquiries). */
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { post } from '@/lib/api';
import { useApi, useAuth } from '@/lib/hooks';
import { Button, Field, Input, Notice, Select, Textarea } from './ui';

export function PageHero({ eyebrow, title, lead, actions, aside, dark }: { eyebrow: string; title: ReactNode; lead: ReactNode; actions?: ReactNode; aside?: ReactNode; dark?: boolean }) {
  return (
    <section className={`relative overflow-hidden ${dark ? 'text-chalk' : ''}`} style={dark ? { background: 'linear-gradient(135deg,#1F1A16 0%,#2a1d15 50%,#5a3018 100%)' } : undefined}>
      <div className={`pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full border-[56px] ${dark ? 'border-acacia/25' : 'border-acacia/15'}`} />
      <div className={`relative mx-auto grid max-w-7xl items-center gap-10 px-4 py-14 md:py-20 ${aside ? 'md:grid-cols-[1.15fr_1fr]' : ''}`}>
        <div className="animate-rise">
          <div className={`label ${dark ? '!text-acacia' : ''}`}>{eyebrow}</div>
          <h1 className="mt-3 font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl">{title}</h1>
          <p className={`mt-5 max-w-2xl text-lg ${dark ? 'text-chalk/75' : 'text-ink/70 dark:text-chalk/70'}`}>{lead}</p>
          {actions && <div className="mt-8 flex flex-wrap gap-3">{actions}</div>}
        </div>
        {aside && <div className="relative flex justify-center">{aside}</div>}
      </div>
    </section>
  );
}

export function Section({ eyebrow, title, lead, children, action, className = '' }: { eyebrow?: string; title?: ReactNode; lead?: ReactNode; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <section className={`mx-auto max-w-7xl px-4 py-10 md:py-14 ${className}`}>
      {(eyebrow || title) && (
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-3xl">
            {eyebrow && <div className="label">{eyebrow}</div>}
            {title && <h2 className="mt-2 font-display text-3xl font-bold tracking-tight">{title}</h2>}
            {lead && <p className="mt-2 text-ink/70 dark:text-chalk/70">{lead}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Steps({ items, dark }: { items: [string, string][]; dark?: boolean }) {
  return (
    <ol className={`grid gap-6 sm:grid-cols-2 ${items.length >= 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
      {items.map(([t, d], i) => (
        <li key={t} className={dark ? '' : 'card p-6'}>
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-acacia font-display font-bold text-ink">{i + 1}</div>
          <div className="mt-3 font-display text-lg font-bold">{t}</div>
          <p className={`mt-1 text-sm ${dark ? 'text-chalk/70' : 'text-ink/70 dark:text-chalk/70'}`}>{d}</p>
        </li>
      ))}
    </ol>
  );
}

export function Checklist({ items, star }: { items: ReactNode[]; star?: boolean }) {
  return (
    <ul className="space-y-2.5">
      {items.map((x, i) => <li key={i} className="flex gap-2.5"><span aria-hidden className="mt-0.5 text-acacia">{star ? '★' : '●'}</span><span>{x}</span></li>)}
    </ul>
  );
}

export function FeatureGrid({ items }: { items: [string, string, string][] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([icon, t, d]) => (
        <div key={t} className="card p-6">
          <div aria-hidden className="flex h-11 w-11 items-center justify-center rounded-xl bg-hide/10 text-xl dark:bg-acacia/15">{icon}</div>
          <div className="mt-3 font-display text-lg font-bold">{t}</div>
          <p className="mt-1 text-sm text-ink/70 dark:text-chalk/70">{d}</p>
        </div>
      ))}
    </div>
  );
}

export function CtaBand({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <section className="mx-auto max-w-7xl px-4 py-10">
      <div className="relative overflow-hidden rounded-3xl bg-hide p-8 text-chalk md:p-12">
        <div className="pointer-events-none absolute -bottom-20 -right-10 h-64 w-64 rounded-full border-[40px] border-acacia/30" />
        <div className="relative max-w-2xl">
          <h2 className="font-display text-3xl font-bold">{title}</h2>
          <p className="mt-2 text-chalk/80">{lead}</p>
          <div className="mt-6 flex flex-wrap gap-3">{children}</div>
        </div>
      </div>
    </section>
  );
}

/** Starts the real business-application flow, preselecting hospital/hotel categories. Visitors create an owner account first. */
export function StartBusinessRegistration({ kind, label = 'Start registration', className = 'btn-primary px-6 py-3 text-base' }: { kind?: 'hospital' | 'hotel'; label?: string; className?: string }) {
  const { me } = useAuth();
  const target = `/business/register${kind ? `?kind=${kind}` : ''}`;
  const href = me ? target : `/register?type=business${kind ? `&kind=${kind}` : ''}`;
  return <Link href={href} className={className}>{label}</Link>;
}

/** Contact / partnership enquiry form. Submits to the shared backend; staff triage it under Admin → Website enquiries. */
export function InquiryForm({ kind = 'contact', topics, organisationLabel }: { kind?: 'contact' | 'partnership' | 'business' | 'hospital' | 'hotel'; topics: string[]; organisationLabel?: string }) {
  const { me } = useAuth();
  const geo = useApi('/geo');
  const [f, setF] = useState({ name: me?.fullName ?? '', email: '', phone: '', organisation: '', cityId: '', topic: topics[0], message: '', website: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErrors({}); setError(null);
    try {
      const r = await post('/public/inquiries', { kind, ...f });
      setDone(r.reference);
    } catch (err: any) {
      if (err?.errors?.length) setErrors(Object.fromEntries(err.errors.map((x: any) => [x.path, x.message])));
      else setError(err?.status === 429 ? 'Too many messages in a short time. Please wait a minute and try again.' : err?.message ?? 'Could not send your message.');
    } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="card p-6" role="status">
        <div className="font-display text-xl font-bold">Thank you — we received your message.</div>
        <p className="mt-2 text-ink/70 dark:text-chalk/70">Your reference is <span className="font-mono font-semibold">{done}</span>. Our team replies by email or phone, usually within two working days.</p>
        <Button variant="secondary" className="mt-4" onClick={() => { setDone(null); setF({ ...f, message: '' }); }}>Send another message</Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="card space-y-4 p-6" noValidate>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" error={errors.name}><Input value={f.name} onChange={set('name')} required autoComplete="name" /></Field>
        <Field label="Email" error={errors.email}><Input type="email" value={f.email} onChange={set('email')} required autoComplete="email" /></Field>
        <Field label="Phone (optional)" hint="Include country code, e.g. +252 or +254" error={errors.phone}><Input type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" /></Field>
        <Field label="City" error={errors.cityId}><Select value={f.cityId} onChange={set('cityId')} placeholder="Select a city" options={(geo.data?.cities ?? []).map((c: any) => ({ value: c.id, label: c.name }))} /></Field>
        {organisationLabel && <Field label={organisationLabel} className="sm:col-span-2" error={errors.organisation}><Input value={f.organisation} onChange={set('organisation')} autoComplete="organization" /></Field>}
        <Field label="Topic" className="sm:col-span-2" error={errors.topic}><Select value={f.topic} onChange={set('topic')} options={topics.map((t) => ({ value: t, label: t }))} /></Field>
        <Field label="Message" className="sm:col-span-2" error={errors.message}><Textarea rows={5} value={f.message} onChange={set('message')} required minLength={10} /></Field>
      </div>
      {/* Honeypot: hidden from people and assistive tech. */}
      <input type="text" name="website" value={f.website} onChange={set('website')} tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      <p className="text-xs text-ink/55 dark:text-chalk/55">We use these details only to answer you. See our <Link href="/privacy" className="link">privacy policy</Link>.</p>
      <Button busy={busy} type="submit" className="w-full py-3 sm:w-auto">Send message</Button>
    </form>
  );
}

/** Clearly labelled demo testimonials, shown until real member stories are collected. */
export const DEMO_TESTIMONIALS: [string, string, string][] = [
  ['“I scan at the till and the discount is already there. My receipts are all in one place.”', 'Standard member', 'Garowe'],
  ['“Booking the paediatrician and seeing our queue number on my phone saved us a morning.”', 'VIP member', 'Mogadishu'],
  ['“GAMBER members find us on the map. Settlements arrive with a clear statement.”', 'Partner pharmacy', 'Nairobi'],
];
export function Testimonials() {
  return (
    <div>
      <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-warning/10 px-3 py-1 text-xs font-semibold text-warning ring-1 ring-warning/25">Demo content — illustrative quotes, not real customers</div>
      <div className="grid gap-4 md:grid-cols-3">
        {DEMO_TESTIMONIALS.map(([q, who, city]) => (
          <figure key={who} className="card p-6">
            <blockquote className="text-ink/85 dark:text-chalk/85">{q}</blockquote>
            <figcaption className="mt-4 text-sm font-semibold">{who} <span className="font-normal text-ink/55 dark:text-chalk/55">· {city} · sample</span></figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
