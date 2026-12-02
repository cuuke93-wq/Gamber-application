/**
 * Secure file storage.
 *  - Private files (identity documents, licences, support attachments) are AES-256-GCM encrypted at rest,
 *    stored outside any web root, served only through an authorised endpoint, and every read is logged.
 *  - Public files (product, business, hotel images) are stored unencrypted and served by id.
 * Uploads are validated by magic bytes (not by the client-declared MIME type) and size.
 * The storage layer is a thin interface so it can be swapped for S3/GCS private buckets in production.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db, schema, type DbOrTx } from '../db/db';
import { config } from '../config';
import { encryptBuffer, decryptBuffer, sha256 } from '../common/crypto';
import { bad } from '../common/http';

const ROOT = path.resolve(config.STORAGE_DIR);

export type UploadedFile = { buffer: Buffer; originalname: string; size: number; mimetype: string };

const SIGNATURES: { mime: string; test: (b: Buffer) => boolean }[] = [
  { mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/webp', test: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
  { mime: 'application/pdf', test: (b) => b.subarray(0, 5).toString() === '%PDF-' },
];

export function sniffMime(buf: Buffer): string | null {
  return SIGNATURES.find((s) => s.test(buf))?.mime ?? null;
}

export async function storeFile(
  file: UploadedFile | undefined, opts: { ownerUserId: string | null; visibility: 'private' | 'public'; purpose: string; allowPdf?: boolean; maxBytes?: number },
  conn: DbOrTx = db,
) {
  if (!file?.buffer?.length) throw bad('A file is required');
  const max = opts.maxBytes ?? 8 * 1024 * 1024;
  if (file.size > max) throw bad(`File too large (max ${Math.round(max / 1024 / 1024)} MB)`);
  const mime = sniffMime(file.buffer);
  if (!mime || (mime === 'application/pdf' && !opts.allowPdf)) throw bad(opts.allowPdf ? 'Only JPEG, PNG, WEBP or PDF files are accepted' : 'Only JPEG, PNG or WEBP images are accepted');

  const id = crypto.randomUUID();
  const sub = new Date().toISOString().slice(0, 7);
  const key = path.join(opts.visibility, sub, `${id}${opts.visibility === 'private' ? '.enc' : ''}`);
  await fs.mkdir(path.join(ROOT, opts.visibility, sub), { recursive: true });
  const bytes = opts.visibility === 'private' ? encryptBuffer(file.buffer) : file.buffer;
  await fs.writeFile(path.join(ROOT, key), bytes, { mode: 0o600 });

  const [row] = await conn.insert(schema.files).values({
    id, ownerUserId: opts.ownerUserId, visibility: opts.visibility, purpose: opts.purpose, mime, size: file.size,
    storageKey: key, sha256: sha256(file.buffer), encrypted: opts.visibility === 'private',
    originalName: file.originalname?.slice(0, 200) ?? null,
  }).returning();
  return row;
}

export async function readFile(fileId: string) {
  const [f] = await db.select().from(schema.files).where(eq(schema.files.id, fileId));
  if (!f) return null;
  const full = path.resolve(ROOT, f.storageKey);
  if (!full.startsWith(ROOT + path.sep)) return null; // path traversal guard
  const raw = await fs.readFile(full);
  return { meta: f, bytes: f.encrypted ? decryptBuffer(raw) : raw };
}

export async function logFileAccess(fileId: string, userId: string | null, action: string, ip?: string) {
  await db.insert(schema.fileAccessLogs).values({ fileId, userId, action, ip: ip ?? null });
}

/** Writes a generated public asset (e.g. seed images) directly. */
export async function storeGeneratedPublic(buf: Buffer, mime: string, purpose: string, conn: DbOrTx = db) {
  const id = crypto.randomUUID();
  const key = path.join('public', 'generated', `${id}`);
  await fs.mkdir(path.join(ROOT, 'public', 'generated'), { recursive: true });
  await fs.writeFile(path.join(ROOT, key), buf);
  const [row] = await conn.insert(schema.files).values({ id, ownerUserId: null, visibility: 'public', purpose, mime, size: buf.length, storageKey: key, sha256: sha256(buf), encrypted: false }).returning();
  return row;
}
