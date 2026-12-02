/**
 * E2E harness: resets the gamber_test database, migrates, seeds demo data, and boots the real
 * NestJS application in-process. Tests talk HTTP to it exactly like the web app does.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { Client } from 'pg';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgres://gamber:gamber@localhost:5432/gamber_test';
process.env.DATABASE_URL = TEST_DB;
process.env.NODE_ENV = 'test';
process.env.STORAGE_DIR = path.join(__dirname, '../../storage-test');
process.env.DISABLE_SCHEDULER = 'true';

const root = path.join(__dirname, '../..');
export const DEMO_PASSWORD = 'Demo#Gamber2026';
export const ADMIN = { identifier: 'admin@gamber.app', password: 'Admin#Gamber2026' };

let app: any;
export let baseUrl = '';

export async function start() {
  const c = new Client({ connectionString: TEST_DB });
  await c.connect();
  await c.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
  await c.end();
  const env = { ...process.env, DATABASE_URL: TEST_DB, NODE_ENV: 'development' };
  execFileSync('npx', ['tsx', 'src/db/migrate.ts'], { cwd: root, env, stdio: 'pipe' });
  execFileSync('npx', ['tsx', 'src/db/seed.ts', '--demo'], { cwd: root, env, stdio: 'pipe' });
  const { createApp } = await import('../../src/main');
  app = await createApp();
  app.useLogger(['error']);
  await app.listen(0);
  baseUrl = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
}

export async function stop() {
  await app?.close();
  const { pool } = await import('../../src/db/db');
  await pool.end().catch(() => {});
}

/** Minimal browser-like client with a cookie jar and the CSRF header. */
export class Api {
  cookie = '';
  async req<T = any>(method: string, url: string, body?: unknown, opts: { expect?: number; csrf?: boolean; form?: FormData } = {}): Promise<T> {
    const headers: Record<string, string> = {};
    if (this.cookie) headers.cookie = this.cookie;
    if (opts.csrf !== false) headers['x-requested-with'] = 'gamber';
    let payload: any;
    if (opts.form) payload = opts.form;
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(baseUrl + url, { method, headers, body: payload });
    const set = res.headers.getSetCookie?.() ?? [];
    for (const s of set) {
      const [kv] = s.split(';');
      if (kv.startsWith('gamber_session=')) this.cookie = kv.endsWith('=') ? '' : kv;
    }
    const text = await res.text();
    const data = text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text;
    const expect = opts.expect ?? (res.status < 300 ? res.status : 200);
    if (res.status !== expect) throw new Error(`${method} ${url} → ${res.status} (expected ${expect}): ${typeof data === 'string' ? data : JSON.stringify(data)}`);
    return data as T;
  }
  get<T = any>(url: string, expect?: number) { return this.req<T>('GET', url, undefined, { expect }); }
  post<T = any>(url: string, body?: unknown, expect?: number) { return this.req<T>('POST', url, body ?? {}, { expect }); }
  put<T = any>(url: string, body?: unknown, expect?: number) { return this.req<T>('PUT', url, body ?? {}, { expect }); }
  patch<T = any>(url: string, body?: unknown, expect?: number) { return this.req<T>('PATCH', url, body ?? {}, { expect }); }
  async upload<T = any>(url: string, fields: Record<string, string>, file: Buffer, name = 'doc.png', expect?: number) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('file', new Blob([new Uint8Array(file)]), name);
    return this.req<T>('POST', url, undefined, { form, expect });
  }
}

export async function login(identifier: string, password = DEMO_PASSWORD) {
  const a = new Api();
  await a.post('/auth/login', { identifier, password });
  return a;
}

/** A valid 1×1 PNG. */
export const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f80f000001010000ffff0300', 'hex');
export const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

export async function geo() {
  const g = await new Api().get('/geo');
  const city = (code: string) => g.cities.find((c: any) => c.code === code);
  const cat = (slug: string) => g.categories.find((c: any) => c.slug === slug);
  return { ...g, city, cat };
}
