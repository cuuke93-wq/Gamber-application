import 'dotenv/config';
import { z } from 'zod';

const key32 = z.string().refine((v) => Buffer.from(v, 'base64').length === 32, 'must be a base64-encoded 32-byte key');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  DATA_ENCRYPTION_KEY: key32,
  HMAC_SECRET: key32,
  SANDBOX_CALLBACK_SECRET: key32,
  STORAGE_DIR: z.string().default('./storage'),
  PAYMENT_MODE: z.enum(['sandbox', 'live']).default('sandbox'),
  ALLOW_LIVE_FINANCIAL_SERVICES: z.string().default('false').transform((v) => v === 'true'),
  SMTP_URL: z.string().optional(),
  SMS_PROVIDER: z.string().default('console'),
  FX_PROVIDER: z.string().default('manual'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Fail fast: never boot with missing secrets.
  console.error('Invalid environment configuration:', parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  process.exit(1);
}
export const config = parsed.data;
export const isProd = config.NODE_ENV === 'production';
export const isDevLike = !isProd;
