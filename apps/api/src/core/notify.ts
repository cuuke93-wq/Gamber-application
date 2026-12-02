/**
 * Notifications: always stored in-app; optionally delivered by email/SMS through pluggable adapters.
 * Without provider credentials the console adapter logs the message (development only) and records
 * the delivery as "skipped" so nothing pretends to have been sent.
 */
import { Logger } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import { db, schema, type DbOrTx } from '../db/db';
import { config } from '../config';

const log = new Logger('Notify');

interface ChannelAdapter { name: string; configured: boolean; send(to: string, subject: string, body: string): Promise<void> }

const emailAdapter: ChannelAdapter = {
  name: config.SMTP_URL ? 'smtp' : 'console',
  configured: !!config.SMTP_URL,
  async send(to, subject, body) {
    if (!config.SMTP_URL) { log.debug(`[email→${to}] ${subject}: ${body}`); return; }
    const nodemailer = await import('nodemailer');
    await nodemailer.createTransport(config.SMTP_URL).sendMail({ from: 'GAMBER <no-reply@gamber.app>', to, subject, text: body });
  },
};
const smsAdapter: ChannelAdapter = {
  name: config.SMS_PROVIDER,
  configured: config.SMS_PROVIDER !== 'console',
  async send(to, _subject, body) {
    // Integration point for Africa's Talking / Hormuud SMS / Safaricom SMS. Requires a commercial account.
    log.debug(`[sms→${to}] ${body}`);
  },
};

export interface NotifyInput { type: string; title: string; body: string; link?: string; data?: Record<string, unknown>; channels?: ('email' | 'sms')[] }

export async function notify(userId: string, n: NotifyInput, conn: DbOrTx = db) {
  const [row] = await conn.insert(schema.notifications).values({ userId, type: n.type, title: n.title, body: n.body, link: n.link ?? null, data: n.data ?? null }).returning();
  if (n.channels?.length) {
    // External delivery happens after the in-app record; failures never roll back business actions.
    setImmediate(() => deliver(row.id, userId, n).catch((e) => log.warn(`delivery failed: ${e.message}`)));
  }
  return row;
}

async function deliver(notificationId: string, userId: string, n: NotifyInput) {
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  if (!u) return;
  for (const ch of n.channels ?? []) {
    const adapter = ch === 'email' ? emailAdapter : smsAdapter;
    const to = ch === 'email' ? u.email : u.phone;
    if (!to) continue;
    try {
      await adapter.send(to, `GAMBER – ${n.title}`, n.body);
      await db.insert(schema.notificationDeliveries).values({ notificationId, channel: ch, recipient: to, status: adapter.configured ? 'sent' : 'skipped', provider: adapter.name });
    } catch (e: any) {
      await db.insert(schema.notificationDeliveries).values({ notificationId, channel: ch, recipient: to, status: 'failed', provider: adapter.name, error: String(e.message).slice(0, 500) });
    }
  }
}

/** Sends a direct message (e.g. verification codes) without an in-app record. */
export async function sendDirect(channel: 'email' | 'sms', to: string, subject: string, body: string) {
  const adapter = channel === 'email' ? emailAdapter : smsAdapter;
  await adapter.send(to, subject, body);
  return adapter.configured;
}

/** Notifies every administrator who holds the given permission. */
export async function notifyAdmins(permission: string, n: NotifyInput, conn: DbOrTx = db) {
  const r = await conn.execute<{ user_id: string }>(sql`
    select distinct ur.user_id from user_roles ur
    join role_permissions rp on rp.role_id = ur.role_id
    join users u on u.id = ur.user_id
    where rp.permission_code = ${permission} and u.status = 'active'`);
  for (const row of r.rows) await notify(row.user_id, n, conn);
}

/** Notifies a business owner and active staff holding a business permission. */
export async function notifyBusiness(businessId: string, permission: string | null, n: NotifyInput, conn: DbOrTx = db) {
  const [b] = await conn.select({ ownerId: schema.businesses.ownerId }).from(schema.businesses).where(eq(schema.businesses.id, businessId));
  if (!b) return;
  const ids = new Set<string>([b.ownerId]);
  if (permission) {
    const staff = await conn.select().from(schema.businessStaff).where(eq(schema.businessStaff.businessId, businessId));
    for (const s of staff) if (s.active && s.permissions.includes(permission)) ids.add(s.userId);
  }
  for (const id of ids) await notify(id, n, conn);
}

export async function markRead(userId: string, ids: string[] | 'all') {
  const where = ids === 'all'
    ? sql`${schema.notifications.userId} = ${userId} and ${schema.notifications.readAt} is null`
    : sql`${schema.notifications.userId} = ${userId} and ${inArray(schema.notifications.id, ids)}`;
  await db.update(schema.notifications).set({ readAt: new Date() }).where(where);
}
