/**
 * Payment gateway adapters.
 *
 * Every provider implements the same interface. Only the SANDBOX adapter is functional out of the box: it
 * simulates a mobile-money push prompt and delivers a signed callback through the exact same verification path
 * a real provider callback uses. Real providers (EVC Plus/WaafiPay, eDahab, Sahal, ZAAD, M-Pesa, Airtel Money,
 * cards, bank transfer) are registered but report `configured: false` until merchant agreements and
 * credentials exist — they never pretend to succeed. See docs/INTEGRATIONS.md for activation steps.
 */
import crypto from 'node:crypto';
import { config, demoFeatures } from '../config';
import { randomCode } from '../common/crypto';

export interface InitiateInput { reference: string; amountMinor: number; currency: string; phone?: string | null; description: string }
export interface InitiateResult { status: 'pending' | 'failed'; providerRef: string; instructions: string; raw?: unknown }
export interface CallbackResult { valid: boolean; eventId: string; reference: string; providerRef: string; status: 'succeeded' | 'failed'; amountMinor: number; currency: string; reason?: string }

export interface PaymentAdapter {
  code: string;
  label: string;
  countries: string[] | null; // null = any
  requiresPhone: boolean;
  configured(): boolean;
  missingConfig(): string[];
  initiate(i: InitiateInput): Promise<InitiateResult>;
  parseCallback(payload: any, signature: string | undefined): CallbackResult;
  refund(providerRef: string, amountMinor: number, currency: string): Promise<{ ok: boolean; refundRef: string }>;
}

const sandboxKey = () => Buffer.from(config.SANDBOX_CALLBACK_SECRET, 'base64');
export function signSandbox(payload: object) {
  return crypto.createHmac('sha256', sandboxKey()).update(JSON.stringify(payload)).digest('hex');
}

const sandbox: PaymentAdapter = {
  code: 'sandbox', label: 'Sandbox (simulated)', countries: null, requiresPhone: false,
  configured: () => config.PAYMENT_MODE === 'sandbox' && demoFeatures,
  missingConfig: () => (!demoFeatures ? ['Sandbox is disabled in production (set PUBLIC_DEMO=true for a demo site)'] : config.PAYMENT_MODE !== 'sandbox' ? ['PAYMENT_MODE must be "sandbox"'] : []),
  async initiate(i) {
    return { status: 'pending', providerRef: `SBX-${randomCode(10)}`, instructions: `SANDBOX: a simulated payment prompt for ${i.currency} ${(i.amountMinor / 100).toFixed(2)} was created. No real money moves. Approve or decline it in the app.` };
  },
  parseCallback(payload, signature) {
    const expected = signSandbox(payload);
    const valid = !!signature && signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
    return { valid, eventId: String(payload?.eventId ?? ''), reference: String(payload?.reference ?? ''), providerRef: String(payload?.providerRef ?? ''), status: payload?.status === 'succeeded' ? 'succeeded' : 'failed', amountMinor: Number(payload?.amountMinor), currency: String(payload?.currency ?? ''), reason: payload?.reason };
  },
  async refund() {
    return { ok: true, refundRef: `SBX-RF-${randomCode(8)}` };
  },
};

/** Registered-but-inactive provider: shows exactly what is required to activate it. */
function pendingProvider(code: string, label: string, countries: string[] | null, env: string[], requiresPhone = true): PaymentAdapter {
  const missing = () => env.filter((k) => !process.env[k]);
  const notActive = () => new Error(`${label} is not activated. Requires a signed merchant agreement, regulatory clearance and credentials (${env.join(', ')}). See docs/INTEGRATIONS.md.`);
  return {
    code, label, countries, requiresPhone,
    // Even with credentials present, the HTTP integration must be implemented against the provider's
    // official API documentation received during onboarding and certified in their test environment.
    configured: () => false,
    missingConfig: () => [...missing(), 'Provider API client implementation & certification'],
    async initiate() { throw notActive(); },
    parseCallback() { return { valid: false, eventId: '', reference: '', providerRef: '', status: 'failed', amountMinor: 0, currency: '', reason: 'provider not activated' }; },
    async refund() { throw notActive(); },
  };
}

export const ADAPTERS: Record<string, PaymentAdapter> = {
  sandbox,
  evc_plus: pendingProvider('evc_plus', 'EVC Plus (WaafiPay)', ['SO'], ['WAAFIPAY_MERCHANT_UID', 'WAAFIPAY_API_USER_ID', 'WAAFIPAY_API_KEY']),
  edahab: pendingProvider('edahab', 'eDahab', ['SO'], ['EDAHAB_API_KEY', 'EDAHAB_SECRET']),
  sahal: pendingProvider('sahal', 'Sahal', ['SO'], ['SAHAL_API_KEY']),
  zaad: pendingProvider('zaad', 'ZAAD', ['SO'], ['ZAAD_API_KEY']),
  mpesa: pendingProvider('mpesa', 'M-Pesa (Daraja STK Push)', ['KE'], ['MPESA_CONSUMER_KEY', 'MPESA_CONSUMER_SECRET', 'MPESA_SHORTCODE', 'MPESA_PASSKEY', 'MPESA_CALLBACK_URL']),
  airtel_money: pendingProvider('airtel_money', 'Airtel Money', ['KE'], ['AIRTEL_CLIENT_ID', 'AIRTEL_CLIENT_SECRET']),
  card: pendingProvider('card', 'Visa / Mastercard', null, ['CARD_PSP_API_KEY'], false),
  bank_transfer: pendingProvider('bank_transfer', 'Bank transfer', null, ['BANK_API_KEY'], false),
};

export function adapterFor(code: string): PaymentAdapter | undefined {
  return ADAPTERS[code];
}
