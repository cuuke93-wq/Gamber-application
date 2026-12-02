const SYMBOL: Record<string, string> = { USD: '$', KES: 'KSh ', SOS: 'Sh.So. ' };

export function money(minor: number | string | null | undefined, currency = 'USD') {
  if (minor === null || minor === undefined || minor === '') return '—';
  const n = Number(minor);
  const sign = n < 0 ? '−' : '';
  const abs = Math.abs(n);
  const major = (abs / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${sign}${SYMBOL[currency] ?? `${currency} `}${major}`;
}
export const usd = (minor: number | string | null | undefined) => money(minor, 'USD');
export const pct = (bps: number | null | undefined) => (bps == null ? '—' : `${(bps / 100).toFixed(bps % 100 ? 2 : 0)}%`);

export function date(d: string | Date | null | undefined, withTime = false) {
  if (!d) return '—';
  const dt = typeof d === 'string' ? new Date(d.length === 10 ? `${d}T00:00:00Z` : d) : d;
  return dt.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}), ...(typeof d === 'string' && d.length === 10 ? { timeZone: 'UTC' } : {}) });
}
export const dateTime = (d: string | Date | null | undefined) => date(d, true);
export const humanize = (s: string | null | undefined) => (s ? s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '—');
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const toMajor = (minor: number) => (minor / 100).toFixed(2);
export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
