/** Business-scoped authorisation and membership gating, enforced server-side on every request. */
import { and, eq } from 'drizzle-orm';
import { db, schema, type DbOrTx } from '../db/db';
import type { AuthUser } from '../common/auth';
import { BUSINESS_PERMISSIONS } from '../common/permissions';
import { forbidden, notFound } from '../common/http';

export type BusinessRow = typeof schema.businesses.$inferSelect;

export async function businessesForUser(userId: string) {
  const owned = await db.select().from(schema.businesses).where(eq(schema.businesses.ownerId, userId));
  const staff = await db.select({ s: schema.businessStaff, b: schema.businesses }).from(schema.businessStaff)
    .innerJoin(schema.businesses, eq(schema.businesses.id, schema.businessStaff.businessId))
    .where(and(eq(schema.businessStaff.userId, userId), eq(schema.businessStaff.active, true)));
  const summary = (b: BusinessRow) => ({ id: b.id, name: b.name, kind: b.kind, status: b.status, code: b.code, currency: b.currency, slug: b.slug });
  return [
    ...owned.map((b) => ({ ...summary(b), role: 'owner', permissions: Object.keys(BUSINESS_PERMISSIONS) })),
    ...staff.map(({ s, b }) => ({ ...summary(b), role: s.staffRole, permissions: s.permissions })),
  ];
}

/**
 * Asserts the user may act on the business with the given business permission.
 * Owners hold every permission; staff hold only those granted by the owner.
 */
export async function assertBusinessAccess(user: AuthUser, businessId: string, perm?: string, opts: { requireApproved?: boolean } = {}, conn: DbOrTx = db) {
  const [b] = await conn.select().from(schema.businesses).where(eq(schema.businesses.id, businessId));
  if (!b) throw notFound('Business');
  let permissions: string[] = [];
  let role = 'owner';
  if (b.ownerId === user.id) permissions = Object.keys(BUSINESS_PERMISSIONS);
  else {
    const [s] = await conn.select().from(schema.businessStaff).where(and(eq(schema.businessStaff.businessId, businessId), eq(schema.businessStaff.userId, user.id), eq(schema.businessStaff.active, true)));
    if (!s) throw forbidden('You are not a member of this business');
    permissions = s.permissions; role = s.staffRole;
  }
  if (perm && !permissions.includes(perm)) throw forbidden(`Your staff role does not include "${perm}"`);
  if (opts.requireApproved && b.status !== 'approved') throw forbidden('This business is not approved yet');
  return { business: b, role, permissions };
}

export async function activeMembership(userId: string, conn: DbOrTx = db) {
  const [row] = await conn.select({ m: schema.memberships, p: schema.memberProfiles }).from(schema.memberships)
    .innerJoin(schema.memberProfiles, eq(schema.memberProfiles.userId, schema.memberships.userId))
    .where(eq(schema.memberships.userId, userId));
  if (!row || row.p.applicationStatus !== 'approved' || row.m.status !== 'active') return null;
  return { level: row.m.level, membership: row.m, profile: row.p };
}

export async function requireActiveMember(userId: string, conn: DbOrTx = db) {
  const m = await activeMembership(userId, conn);
  if (!m) throw forbidden('An approved, active GAMBER membership is required');
  return m;
}
