'use client';
import { useState, type ButtonHTMLAttributes, type ReactNode, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import Link from 'next/link';
import { humanize } from '@/lib/format';

export function Button({ busy, variant = 'primary', className = '', children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; variant?: 'primary' | 'secondary' | 'ghost' | 'danger' }) {
  return (
    <button {...p} disabled={busy || p.disabled} className={`btn-${variant} ${className}`}>
      {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}

export function Field({ label, hint, error, children, className = '' }: { label: string; hint?: string; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-sm font-medium text-ink/80 dark:text-chalk/80">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-ink/55 dark:text-chalk/50">{hint}</span>}
      {error && <span className="mt-1 block text-xs font-medium text-danger">{error}</span>}
    </label>
  );
}
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={`input ${p.className ?? ''}`} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} {...p} className={`input ${p.className ?? ''}`} />;
export function Select({ options, placeholder, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[]; placeholder?: string }) {
  return (
    <select {...p} className={`input ${p.className ?? ''}`}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Card({ title, action, children, className = '', pad = true }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`card ${pad ? 'p-5' : ''} ${className}`}>
      {(title || action) && <div className={`mb-4 flex items-center justify-between gap-3 ${pad ? '' : 'px-5 pt-5'}`}><h2 className="font-display text-lg font-bold">{title}</h2>{action}</div>}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, action, back }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; back?: string }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        {back && <Link href={back} className="mb-1 inline-block text-sm text-ink/60 hover:text-hide dark:text-chalk/60">← Back</Link>}
        <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-ink/65 dark:text-chalk/65">{subtitle}</p>}
      </div>
      {action && <div className="flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}

const STATUS_TONE: Record<string, string> = {
  approved: 'green', active: 'green', succeeded: 'green', paid: 'green', confirmed: 'green', completed: 'green', verified: 'green', resolved: 'green', checked_in: 'green', available: 'green', auto_upgraded: 'green', repaid: 'green', processed: 'green', ready: 'green',
  pending: 'amber', pending_review: 'amber', submitted: 'amber', under_review: 'amber', awaiting_member: 'amber', awaiting_business: 'amber', pending_provider: 'amber', pending_payment: 'amber', pending_approval: 'amber', requested: 'amber', open: 'amber', waiting: 'amber', arrived: 'amber', eligible: 'amber', in_progress: 'amber', waiting_customer: 'amber', processing: 'amber', draft: 'gray', called: 'blue', in_consultation: 'blue',
  info_required: 'amber', partially_refunded: 'amber', overdue: 'red', rejected: 'red', suspended: 'red', failed: 'red', cancelled: 'gray', expired: 'gray', refunded: 'gray', no_show: 'red', defaulted: 'red', closed: 'gray', ended: 'gray', archived: 'gray', checked_out: 'gray', maintenance: 'red', on_leave: 'gray', unavailable: 'gray', inactive: 'gray',
  vip: 'gold', standard: 'brown', sandbox: 'blue', live: 'green', disabled: 'gray',
};
const TONES: Record<string, string> = {
  green: 'bg-success/10 text-success ring-success/20', amber: 'bg-warning/10 text-warning ring-warning/25', red: 'bg-danger/10 text-danger ring-danger/20',
  gray: 'bg-ink/5 text-ink/60 ring-ink/10 dark:bg-white/10 dark:text-chalk/60', blue: 'bg-sky-700/10 text-sky-800 ring-sky-700/20 dark:text-sky-300',
  gold: 'bg-acacia/20 text-hide ring-acacia/40 dark:text-acacia', brown: 'bg-hide/10 text-hide ring-hide/20 dark:text-acacia',
};
export function Badge({ status, children }: { status?: string | null; children?: ReactNode }) {
  const tone = TONES[STATUS_TONE[status ?? ''] ?? 'gray'];
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${tone}`}>{children ?? humanize(status)}</span>;
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'brown' | 'dark' }) {
  return (
    <div className={`rounded-2xl p-4 ring-1 ${tone === 'brown' ? 'bg-hide text-chalk ring-hide' : tone === 'dark' ? 'bg-ink text-chalk ring-ink' : 'bg-white ring-black/5 dark:bg-ink-800 dark:ring-white/10'}`}>
      <div className={`text-xs font-semibold uppercase tracking-wider ${tone ? 'text-chalk/70' : 'text-ink/55 dark:text-chalk/55'}`}>{label}</div>
      <div className="mt-1.5 break-words font-display text-lg font-bold leading-tight xl:text-xl 2xl:text-2xl">{value}</div>
      {hint && <div className={`mt-0.5 text-xs ${tone ? 'text-chalk/70' : 'text-ink/55 dark:text-chalk/55'}`}>{hint}</div>}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="flex items-center gap-3 p-8 text-ink/60 dark:text-chalk/60"><span className="h-5 w-5 animate-spin rounded-full border-2 border-hide border-t-transparent" />{label}</div>;
}
export function ErrorBox({ error }: { error: any }) {
  if (!error) return null;
  return <div className="rounded-xl bg-danger/10 p-4 text-sm font-medium text-danger ring-1 ring-danger/20">{error.message ?? String(error)}</div>;
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-chalk-200 px-6 py-12 text-center dark:border-white/10">
      <div className="font-display text-lg font-bold">{title}</div>
      {children && <div className="mt-1 max-w-md text-sm text-ink/60 dark:text-chalk/60">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warning' | 'success' | 'danger'; children: ReactNode }) {
  const cls = { info: 'bg-hide/8 text-hide ring-hide/15 dark:text-acacia', warning: 'bg-warning/10 text-warning ring-warning/25', success: 'bg-success/10 text-success ring-success/20', danger: 'bg-danger/10 text-danger ring-danger/20' }[tone];
  return <div className={`rounded-xl px-4 py-3 text-sm ring-1 ${cls}`}>{children}</div>;
}
export function SandboxBanner({ text = 'Sandbox payments — no real money moves.' }: { text?: string }) {
  return <div className="rounded-xl bg-sky-700/10 px-4 py-2.5 text-sm font-semibold text-sky-900 ring-1 ring-sky-700/20 dark:text-sky-200">SANDBOX · {text}</div>;
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className={`animate-rise max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl dark:bg-ink-800 ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-xl font-bold">{title}</h3>
          <button onClick={onClose} className="rounded-full p-1 text-2xl leading-none text-ink/50 hover:bg-chalk dark:text-chalk/50" aria-label="Close">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto rounded-xl bg-chalk-200/70 p-1 dark:bg-white/5">
      {tabs.map((t) => (
        <button key={t.value} onClick={() => onChange(t.value)} className={`whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-semibold transition ${value === t.value ? 'bg-white text-hide shadow-sm dark:bg-ink-700 dark:text-acacia' : 'text-ink/60 hover:text-ink dark:text-chalk/60'}`}>
          {t.label}{t.count !== undefined && <span className="ml-1.5 rounded-full bg-hide/10 px-1.5 text-xs">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export interface Column<T> { key: string; label: string; render?: (row: T) => ReactNode; className?: string }
export function Table<T>({ rows, columns, empty = 'Nothing here yet', onRow }: { rows: T[] | null | undefined; columns: Column<T>[]; empty?: string; onRow?: (r: T) => void }) {
  if (!rows) return <Loading />;
  if (!rows.length) return <div className="px-3 py-8 text-center text-sm text-ink/50 dark:text-chalk/50">{empty}</div>;
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="table-base">
        <thead><tr>{columns.map((c) => <th key={c.key} className={c.className}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={(r as any).id ?? i} onClick={onRow ? () => onRow(r) : undefined} className={onRow ? 'cursor-pointer hover:bg-chalk/60 dark:hover:bg-white/5' : ''}>
              {columns.map((c) => <td key={c.key} className={c.className}>{c.render ? c.render(r) : String((r as any)[c.key] ?? '—')}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Progress({ value, tone = 'brown' }: { value: number; tone?: 'brown' | 'gold' }) {
  return (
    <div className="h-3 w-full overflow-hidden rounded-full bg-chalk-200 dark:bg-white/10">
      <div className={`h-full rounded-full transition-all duration-700 ${tone === 'gold' ? 'bg-acacia' : 'bg-hide'}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}

export function QrSvg({ svg, size = 220 }: { svg: string; size?: number }) {
  return <div className="rounded-2xl bg-white p-3 ring-1 ring-black/10" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function FilePick({ label, accept = 'image/jpeg,image/png,image/webp', onFile, busy, hint }: { label: string; accept?: string; onFile: (f: File) => void; busy?: boolean; hint?: string }) {
  const [name, setName] = useState('');
  return (
    <label className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border-2 border-dashed border-chalk-200 px-4 py-3 text-sm transition hover:border-acacia dark:border-white/15 ${busy ? 'opacity-60' : ''}`}>
      <span><span className="font-semibold">{label}</span>{hint && <span className="block text-xs text-ink/50 dark:text-chalk/50">{hint}</span>}{name && <span className="block text-xs text-success">{name}</span>}</span>
      <span className="btn-secondary px-3 py-1.5 text-sm">{busy ? 'Uploading…' : 'Choose file'}</span>
      <input type="file" accept={accept} className="hidden" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) { setName(f.name); onFile(f); } e.target.value = ''; }} />
    </label>
  );
}

export function KV({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k}><dt className="text-xs font-semibold uppercase tracking-wide text-ink/50 dark:text-chalk/50">{k}</dt><dd className="mt-0.5 break-words">{v ?? '—'}</dd></div>
      ))}
    </dl>
  );
}

/** Small bar chart rendered with divs (no chart library). */
export function Bars({ data, format = (v: number) => String(v), height = 140 }: { data: { label: string; value: number }[]; format?: (v: number) => string; height?: number }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="flex items-end gap-1" style={{ height }}>
      {data.map((d) => (
        <div key={d.label} className="group relative flex h-full flex-1 flex-col justify-end">
          <div className="rounded-t-md bg-hide/80 transition group-hover:bg-acacia" style={{ height: `${(d.value / max) * 100}%`, minHeight: d.value ? 3 : 0 }} />
          <div className="pointer-events-none absolute -top-7 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink px-2 py-0.5 text-xs text-chalk group-hover:block">{d.label}: {format(d.value)}</div>
        </div>
      ))}
    </div>
  );
}

export function useForm<T extends Record<string, any>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const set = (k: keyof T) => (e: { target: { value: string } } | string) => setValues((v) => ({ ...v, [k]: typeof e === 'string' ? e : e.target.value }));
  return { values, set, setValues };
}
