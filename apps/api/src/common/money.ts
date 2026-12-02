/**
 * Pure money helpers. All amounts are integer minor units (cents). No floating point money.
 */
export const SUPPORTED_CURRENCIES = ['USD', 'SOS', 'KES'] as const;
export type Currency = (typeof SUPPORTED_CURRENCIES)[number];

/** Percentage of an amount in basis points, rounded half-up to the nearest minor unit. */
export function bpsOf(amountMinor: number, bps: number): number {
  assertInt(amountMinor, 'amount'); assertInt(bps, 'bps');
  if (amountMinor < 0) throw new Error('amount must be non-negative');
  if (bps < 0 || bps > 10_000) throw new Error('bps out of range');
  return Math.floor((amountMinor * bps + 5_000) / 10_000);
}

/** Convert a minor amount to USD minor using a usd-per-unit rate. */
export function toUsdMinor(amountMinor: number, currency: string, usdPerUnit: string | number): number {
  if (currency === 'USD') return amountMinor;
  const rate = Number(usdPerUnit);
  if (!(rate > 0)) throw new Error(`invalid FX rate for ${currency}`);
  return Math.round(amountMinor * rate);
}
export function fromUsdMinor(usdMinor: number, currency: string, usdPerUnit: string | number): number {
  if (currency === 'USD') return usdMinor;
  const rate = Number(usdPerUnit);
  if (!(rate > 0)) throw new Error(`invalid FX rate for ${currency}`);
  return Math.round(usdMinor / rate);
}

export function parseMajorToMinor(major: string | number): number {
  const s = typeof major === 'number' ? major.toFixed(2) : major.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error('invalid amount');
  const [i, f = ''] = s.split('.');
  return Number(i) * 100 + Number((f + '00').slice(0, 2));
}

export function formatMinor(minor: number, currency: string): string {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  const major = Math.floor(abs / 100).toLocaleString('en-US');
  return `${sign}${currency} ${major}.${String(abs % 100).padStart(2, '0')}`;
}

function assertInt(n: number, name: string) {
  if (!Number.isSafeInteger(n)) throw new Error(`${name} must be a safe integer`);
}

/** Splits an amount across lines proportionally so the parts sum exactly to the total. */
export function allocateProportionally(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) return weights.map(() => 0);
  const raw = weights.map((w) => Math.floor((total * w) / sum));
  let remainder = total - raw.reduce((a, b) => a + b, 0);
  for (let i = 0; remainder > 0; i = (i + 1) % raw.length) { if (weights[i] > 0) { raw[i]++; remainder--; } }
  return raw;
}
