/** Business registration, verification, profile, staff and QR code management. */
import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { and, count, desc, eq, ilike, or } from 'drizzle-orm';
import { z } from 'zod';
import QRCode from 'qrcode';
import { db, schema } from '../db/db';
import { CurrentUser, Perms, type AuthUser } from '../common/auth';
import { bad, conflict, forbidden, ipOf, notFound, paged, parse, zCurrency, zPage, zPhone, zTime } from '../common/http';
import { decrypt, encrypt, hashSecret, randomCode, randomToken, sign, verifySignature } from '../common/crypto';
import { BUSINESS_PERMISSIONS, STAFF_ROLE_DEFAULTS } from '../common/permissions';
import { audit } from '../core/core';
import { storeFile, type UploadedFile as UF } from '../core/files';
import { notify, notifyAdmins } from '../core/notify';
import { assertBusinessAccess } from './access';

const upload = FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } });

const InfoSchema = z.object({
  name: z.string().trim().min(2).max(120),
  categoryId: z.string().uuid(),
  description: z.string().trim().max(2000).optional(),
  countryId: z.string().uuid(),
  cityId: z.string().uuid(),
  district: z.string().trim().max(100).optional(),
  address: z.string().trim().min(3).max(300),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  phone: zPhone,
  email: z.string().trim().toLowerCase().email(),
  registrationNumber: z.string().trim().min(2).max(60),
  currency: zCurrency.optional(),
});
const OwnerSchema = z.object({ legalName: z.string().trim().min(3).max(120), idNumber: z.string().trim().min(5).max(40), phone: zPhone });
const FinanceSchema = z.object({
  bankName: z.string().trim().max(120).optional(), accountHolder: z.string().trim().max(120).optional(), accountNumber: z.string().trim().max(60).optional(),
  paymentProviderDetails: z.string().trim().max(300).optional(),
});

export function businessQrPayload(code: string, version: number) {
  return `GAMBER:B:${code}:${version}:${sign(`B|${code}|${version}`)}`;
}
export function parseBusinessQr(payload: string) {
  const m = /^GAMBER:B:([A-Z0-9-]+):(\d+):([A-Za-z0-9_-]+)$/.exec(payload.trim());
  if (!m || !verifySignature(`B|${m[1]}|${m[2]}`, m[3])) return null;
  return { code: m[1], version: Number(m[2]) };
}
function slugify(s: string) {
  return `${s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 50)}-${randomCode(4).toLowerCase()}`;
}

async function detail(businessId: string, revealFinance: boolean) {
  const [b] = await db.select({ b: schema.businesses, c: schema.categories, city: schema.cities, country: schema.countries })
    .from(schema.businesses).innerJoin(schema.categories, eq(schema.categories.id, schema.businesses.categoryId))
    .innerJoin(schema.cities, eq(schema.cities.id, schema.businesses.cityId)).innerJoin(schema.countries, eq(schema.countries.id, schema.businesses.countryId))
    .where(eq(schema.businesses.id, businessId));
  if (!b) throw notFound('Business');
  const [s] = await db.select().from(schema.businessSensitive).where(eq(schema.businessSensitive.businessId, businessId));
  const docs = await db.select({ d: schema.businessDocuments, f: schema.files }).from(schema.businessDocuments)
    .innerJoin(schema.files, eq(schema.files.id, schema.businessDocuments.fileId)).where(eq(schema.businessDocuments.businessId, businessId));
  const images = await db.select().from(schema.businessImages).where(eq(schema.businessImages.businessId, businessId));
  const mask = (v: string | null) => { const p = decrypt(v); return p ? (revealFinance ? p : `••••${p.slice(-4)}`) : null; };
  return {
    ...b.b, category: b.c, city: b.city, country: { id: b.country.id, name: b.country.name, code: b.country.code },
    owner: s ? { legalName: decrypt(s.ownerLegalNameEnc), idNumber: mask(s.ownerIdNumberEnc), phone: mask(s.ownerPhoneEnc) } : null,
    finance: s ? {
      bankName: decrypt(s.bankNameEnc), accountHolder: decrypt(s.accountHolderEnc), accountNumber: mask(s.accountNumberEnc),
      paymentProviderDetails: revealFinance ? decrypt(s.paymentProviderDetailsEnc) : (s.paymentProviderDetailsEnc ? '(on file)' : null),
      financialStatus: s.financialStatus, financialVerifiedAt: s.financialVerifiedAt,
    } : null,
    documents: docs.map(({ d, f }) => ({ id: d.id, docType: d.docType, fileId: f.id, mime: f.mime, createdAt: d.createdAt })),
    images: images.map((i) => i.fileId),
  };
}

@Controller()
export class BusinessesController {
  /* ───────── Registration ───────── */
  @Post('businesses')
  async register(@CurrentUser() u: AuthUser, @Body() body: unknown, @Req() req: Request) {
    const d = parse(z.object({ info: InfoSchema, owner: OwnerSchema, finance: FinanceSchema.optional() }), body);
    if (u.accountType === 'staff') throw forbidden('Staff accounts cannot register businesses');
    const [cat] = await db.select().from(schema.categories).where(eq(schema.categories.id, d.info.categoryId));
    const [city] = await db.select().from(schema.cities).where(eq(schema.cities.id, d.info.cityId));
    const [country] = await db.select().from(schema.countries).where(eq(schema.countries.id, d.info.countryId));
    if (!cat || !city || !country || city.countryId !== country.id) throw bad('Invalid category, city or country');
    const allowedCurrencies = country.code === 'SO' ? ['USD', 'SOS'] : [country.defaultCurrency, 'USD'];
    const currency = d.info.currency ?? country.defaultCurrency;
    if (!allowedCurrencies.includes(currency)) throw bad(`Businesses in ${country.name} can price in ${allowedCurrencies.join(' or ')}`);
    const b = await db.transaction(async (tx) => {
      const [row] = await tx.insert(schema.businesses).values({
        ...d.info, ownerId: u.id, code: `GB-${randomCode(6)}`, slug: slugify(d.info.name), kind: cat.kind,
        currency, status: 'pending', displayToken: randomToken(18),
      }).returning();
      await tx.insert(schema.businessSensitive).values({
        businessId: row.id, ownerLegalNameEnc: encrypt(d.owner.legalName), ownerIdNumberEnc: encrypt(d.owner.idNumber), ownerPhoneEnc: encrypt(d.owner.phone),
        bankNameEnc: encrypt(d.finance?.bankName), accountHolderEnc: encrypt(d.finance?.accountHolder), accountNumberEnc: encrypt(d.finance?.accountNumber),
        paymentProviderDetailsEnc: encrypt(d.finance?.paymentProviderDetails),
      });
      await audit(u.id, 'business.registered', 'business', row.id, { name: row.name }, ipOf(req), tx);
      return row;
    });
    await notifyAdmins('businesses.review', { type: 'admin_new_business_application', title: 'New business application', body: `${b.name} (${cat.name}, ${city.name}) applied to join GAMBER.`, link: `/admin/businesses/${b.id}` });
    await notify(u.id, { type: 'business_registration_received', title: 'Business application received', body: `Upload your registration certificate, licence and owner ID to complete verification of ${b.name}.`, link: `/business/${b.id}/profile` });
    return b;
  }

  @Get('businesses/:id/manage')
  async manageDetail(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const { role, permissions } = await assertBusinessAccess(u, id);
    return { ...(await detail(id, false)), myRole: role, myPermissions: permissions };
  }

  @Patch('businesses/:id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const { business } = await assertBusinessAccess(u, id, 'settings.manage');
    const d = parse(InfoSchema.partial().omit({ categoryId: true, countryId: true, currency: true }).extend({
      vipPrivileges: z.string().trim().max(1000).optional(), checkInTime: zTime.optional(), checkOutTime: zTime.optional(),
      houseRules: z.string().trim().max(2000).optional(), facilities: z.array(z.string().trim().max(60)).max(40).optional(),
      finance: FinanceSchema.optional(),
    }), body);
    const { finance, ...info } = d;
    if (info.cityId) {
      const [city] = await db.select().from(schema.cities).where(eq(schema.cities.id, info.cityId));
      if (!city || city.countryId !== business.countryId) throw bad('City must be in the business country');
    }
    await db.transaction(async (tx) => {
      if (Object.keys(info).length) await tx.update(schema.businesses).set({ ...info, updatedAt: new Date() }).where(eq(schema.businesses.id, id));
      if (finance) {
        await tx.update(schema.businessSensitive).set({
          bankNameEnc: encrypt(finance.bankName), accountHolderEnc: encrypt(finance.accountHolder), accountNumberEnc: encrypt(finance.accountNumber),
          paymentProviderDetailsEnc: encrypt(finance.paymentProviderDetails), financialStatus: 'pending', financialVerifiedAt: null, updatedAt: new Date(),
        }).where(eq(schema.businessSensitive.businessId, id));
      }
    });
    await audit(u.id, 'business.updated', 'business', id, { fields: Object.keys(d) }, ipOf(req));
    return detail(id, false);
  }

  @Post('businesses/:id/documents') @UseInterceptors(upload)
  async uploadDoc(@CurrentUser() u: AuthUser, @Param('id') id: string, @UploadedFile() file: UF, @Body() body: unknown, @Req() req: Request) {
    const { business } = await assertBusinessAccess(u, id, 'settings.manage');
    const d = parse(z.object({ docType: z.enum(['registration_certificate', 'license', 'permit', 'owner_id', 'owner_photo', 'other']) }), body);
    const f = await storeFile(file, { ownerUserId: u.id, visibility: 'private', purpose: `business_${d.docType}`, allowPdf: true });
    const [doc] = await db.insert(schema.businessDocuments).values({ businessId: id, docType: d.docType, fileId: f.id }).returning();
    if (business.status === 'info_required') await db.update(schema.businesses).set({ status: 'pending' }).where(eq(schema.businesses.id, id));
    await audit(u.id, 'business.document_uploaded', 'business', id, { docType: d.docType }, ipOf(req));
    return doc;
  }

  /** Public images: logo, cover photo, gallery. */
  @Post('businesses/:id/images') @UseInterceptors(upload)
  async uploadImage(@CurrentUser() u: AuthUser, @Param('id') id: string, @UploadedFile() file: UF, @Body() body: unknown) {
    await assertBusinessAccess(u, id, 'settings.manage');
    const d = parse(z.object({ kind: z.enum(['logo', 'cover', 'gallery']) }), body);
    const f = await storeFile(file, { ownerUserId: u.id, visibility: 'public', purpose: `business_${d.kind}` });
    if (d.kind === 'logo') await db.update(schema.businesses).set({ logoFileId: f.id }).where(eq(schema.businesses.id, id));
    else if (d.kind === 'cover') await db.update(schema.businesses).set({ coverFileId: f.id }).where(eq(schema.businesses.id, id));
    else await db.insert(schema.businessImages).values({ businessId: id, fileId: f.id });
    return { fileId: f.id };
  }

  @Post('businesses/:id/resubmit')
  async resubmit(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const { business } = await assertBusinessAccess(u, id, 'settings.manage');
    if (!['info_required', 'rejected'].includes(business.status)) throw bad('Only applications needing information can be resubmitted');
    await db.update(schema.businesses).set({ status: 'pending' }).where(eq(schema.businesses.id, id));
    await notifyAdmins('businesses.review', { type: 'admin_business_resubmitted', title: 'Business application resubmitted', body: `${business.name} updated its application.`, link: `/admin/businesses/${id}` });
    return { status: 'pending' };
  }

  /* ───────── QR code ───────── */
  @Get('businesses/:id/qr')
  async qr(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const { business } = await assertBusinessAccess(u, id, 'pos.charge', { requireApproved: true });
    const payload = businessQrPayload(business.code, business.qrVersion);
    return {
      code: business.code, version: business.qrVersion, payload,
      svg: await QRCode.toString(payload, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#1F1A16', light: '#FFFFFF' } }),
      png: await QRCode.toDataURL(payload, { margin: 2, width: 1024, errorCorrectionLevel: 'M' }),
    };
  }

  /** Invalidates every printed copy of the static QR (e.g. after tampering). */
  @Post('businesses/:id/qr/rotate')
  async rotateQr(@CurrentUser() u: AuthUser, @Param('id') id: string, @Req() req: Request) {
    const { business } = await assertBusinessAccess(u, id, 'settings.manage', { requireApproved: true });
    await db.transaction(async (tx) => {
      await tx.update(schema.qrCodes).set({ active: false }).where(and(eq(schema.qrCodes.businessId, id), eq(schema.qrCodes.type, 'static')));
      await tx.update(schema.businesses).set({ qrVersion: business.qrVersion + 1 }).where(eq(schema.businesses.id, id));
      await tx.insert(schema.qrCodes).values({ businessId: id, type: 'static', version: business.qrVersion + 1 });
    });
    await audit(u.id, 'business.qr_rotated', 'business', id, { version: business.qrVersion + 1 }, ipOf(req));
    return this.qr(u, id);
  }

  /* ───────── Staff ───────── */
  @Get('businesses/:id/staff')
  async staff(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await assertBusinessAccess(u, id, 'staff.manage');
    const rows = await db.select({ s: schema.businessStaff, u: schema.users }).from(schema.businessStaff)
      .innerJoin(schema.users, eq(schema.users.id, schema.businessStaff.userId)).where(eq(schema.businessStaff.businessId, id));
    return {
      catalogue: BUSINESS_PERMISSIONS, roleDefaults: STAFF_ROLE_DEFAULTS,
      staff: rows.map(({ s, u: usr }) => ({ id: s.id, userId: usr.id, fullName: usr.fullName, email: usr.email, phone: usr.phone, staffRole: s.staffRole, permissions: s.permissions, active: s.active, createdAt: s.createdAt })),
    };
  }

  @Post('businesses/:id/staff')
  async addStaff(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const { business } = await assertBusinessAccess(u, id, 'staff.manage');
    const d = parse(z.object({
      fullName: z.string().trim().min(3), email: z.string().trim().toLowerCase().email(), phone: zPhone,
      temporaryPassword: z.string().min(8).regex(/[A-Za-z]/).regex(/[0-9]/),
      staffRole: z.enum(['manager', 'cashier', 'sales', 'booking_manager', 'receptionist', 'hospital_manager', 'doctor', 'hotel_manager']),
      permissions: z.array(z.enum(Object.keys(BUSINESS_PERMISSIONS) as [string, ...string[]])).optional(),
    }), body);
    const [plan] = await db.select({ p: schema.subscriptionPlans }).from(schema.businessSubscriptions)
      .innerJoin(schema.subscriptionPlans, eq(schema.subscriptionPlans.id, schema.businessSubscriptions.planId))
      .where(and(eq(schema.businessSubscriptions.businessId, id), eq(schema.businessSubscriptions.status, 'active'))).limit(1);
    const [{ n }] = await db.select({ n: count() }).from(schema.businessStaff).where(and(eq(schema.businessStaff.businessId, id), eq(schema.businessStaff.active, true)));
    const maxStaff = plan?.p.maxStaff ?? 1;
    if (n >= maxStaff) throw forbidden(`Your subscription allows ${maxStaff} staff account(s). Upgrade your plan to add more.`);
    const perms = d.permissions ?? STAFF_ROLE_DEFAULTS[d.staffRole];
    if (perms.includes('staff.manage') && business.ownerId !== u.id) throw forbidden('Only the owner can delegate staff management');
    const row = await db.transaction(async (tx) => {
      let [usr] = await tx.select().from(schema.users).where(or(eq(schema.users.email, d.email), eq(schema.users.phone, d.phone)));
      if (!usr) {
        [usr] = await tx.insert(schema.users).values({ fullName: d.fullName, email: d.email, phone: d.phone, passwordHash: await hashSecret(d.temporaryPassword), accountType: 'staff' }).returning();
      }
      const [exists] = await tx.select().from(schema.businessStaff).where(and(eq(schema.businessStaff.businessId, id), eq(schema.businessStaff.userId, usr.id)));
      if (exists) throw conflict('This person is already a staff member');
      const [s] = await tx.insert(schema.businessStaff).values({ businessId: id, userId: usr.id, staffRole: d.staffRole, permissions: perms }).returning();
      if (d.staffRole === 'doctor') {
        // Link to an existing doctor profile with the same name if present.
        await tx.update(schema.doctors).set({ userId: usr.id }).where(and(eq(schema.doctors.businessId, id), eq(schema.doctors.fullName, d.fullName)));
      }
      await audit(u.id, 'business.staff_added', 'business', id, { staffUserId: usr.id, role: d.staffRole, permissions: perms }, ipOf(req), tx);
      return s;
    });
    await notify(row.userId, { type: 'staff_added', title: `You were added to ${business.name}`, body: `Role: ${d.staffRole.replace('_', ' ')}. Sign in with your email to start.`, link: `/business/${id}` });
    return row;
  }

  @Patch('businesses/:id/staff/:staffId')
  async updateStaff(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('staffId') staffId: string, @Body() body: unknown, @Req() req: Request) {
    const { business } = await assertBusinessAccess(u, id, 'staff.manage');
    const d = parse(z.object({
      staffRole: z.enum(['manager', 'cashier', 'sales', 'booking_manager', 'receptionist', 'hospital_manager', 'doctor', 'hotel_manager']).optional(),
      permissions: z.array(z.enum(Object.keys(BUSINESS_PERMISSIONS) as [string, ...string[]])).optional(), active: z.boolean().optional(),
    }), body);
    if (d.permissions?.includes('staff.manage') && business.ownerId !== u.id) throw forbidden('Only the owner can delegate staff management');
    const [s] = await db.update(schema.businessStaff).set(d).where(and(eq(schema.businessStaff.id, staffId), eq(schema.businessStaff.businessId, id))).returning();
    if (!s) throw notFound('Staff member');
    await audit(u.id, 'business.staff_updated', 'business', id, { staffId, ...d }, ipOf(req));
    return s;
  }

  @Delete('businesses/:id/staff/:staffId')
  async removeStaff(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('staffId') staffId: string, @Req() req: Request) {
    await assertBusinessAccess(u, id, 'staff.manage');
    await db.update(schema.businessStaff).set({ active: false }).where(and(eq(schema.businessStaff.id, staffId), eq(schema.businessStaff.businessId, id)));
    await audit(u.id, 'business.staff_removed', 'business', id, { staffId }, ipOf(req));
    return { ok: true };
  }

  /* ───────── Administration ───────── */
  @Perms('businesses.review') @Get('admin/businesses')
  async adminList(@Query() q: unknown) {
    const d = parse(zPage.extend({ status: z.string().optional(), kind: z.string().optional(), cityId: z.string().uuid().optional(), search: z.string().optional() }), q);
    const conds = [] as any[];
    if (d.status) conds.push(eq(schema.businesses.status, d.status as any));
    if (d.kind) conds.push(eq(schema.businesses.kind, d.kind as any));
    if (d.cityId) conds.push(eq(schema.businesses.cityId, d.cityId));
    if (d.search) conds.push(or(ilike(schema.businesses.name, `%${d.search}%`), ilike(schema.businesses.code, `%${d.search}%`)));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db.select({
      id: schema.businesses.id, name: schema.businesses.name, code: schema.businesses.code, kind: schema.businesses.kind, status: schema.businesses.status,
      category: schema.categories.name, city: schema.cities.name, createdAt: schema.businesses.createdAt, owner: schema.users.fullName,
    }).from(schema.businesses).innerJoin(schema.categories, eq(schema.categories.id, schema.businesses.categoryId))
      .innerJoin(schema.cities, eq(schema.cities.id, schema.businesses.cityId)).innerJoin(schema.users, eq(schema.users.id, schema.businesses.ownerId))
      .where(where).orderBy(desc(schema.businesses.createdAt)).limit(d.pageSize).offset((d.page - 1) * d.pageSize);
    const [{ n }] = await db.select({ n: count() }).from(schema.businesses).where(where);
    return paged(rows, n, d.page, d.pageSize);
  }

  @Perms('businesses.review') @Get('admin/businesses/:id')
  async adminDetail(@Param('id') id: string, @CurrentUser() u: AuthUser, @Req() req: Request) {
    await audit(u.id, 'business.sensitive_viewed', 'business', id, {}, ipOf(req));
    const b = await detail(id, true);
    const [owner] = await db.select({ fullName: schema.users.fullName, email: schema.users.email, phone: schema.users.phone }).from(schema.users).where(eq(schema.users.id, b.ownerId));
    return { ...b, ownerAccount: owner };
  }

  @Perms('businesses.review') @Post('admin/businesses/:id/decision')
  async decide(@Param('id') id: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const d = parse(z.object({ decision: z.enum(['under_review', 'approve', 'reject', 'request_info']), note: z.string().trim().max(1000).optional() }), body);
    if (['reject', 'request_info'].includes(d.decision) && !d.note) throw bad('A note is required');
    const b = await detail(id, false);
    if (b.ownerId === u.id) throw forbidden('You cannot review your own business');
    if (!['pending', 'under_review', 'info_required'].includes(b.status)) throw bad(`Business is ${b.status}`);
    if (d.decision === 'approve') {
      const types = new Set(b.documents.map((x) => x.docType));
      const missing = (['registration_certificate', 'license', 'owner_id'] as const).filter((t) => !types.has(t));
      if (missing.length) throw bad(`Cannot approve: missing documents (${missing.join(', ')})`);
    }
    const status = ({ under_review: 'under_review', approve: 'approved', reject: 'rejected', request_info: 'info_required' } as const)[d.decision];
    await db.transaction(async (tx) => {
      await tx.update(schema.businesses).set({ status, reviewNote: d.note ?? null, reviewedBy: u.id, reviewedAt: new Date() }).where(eq(schema.businesses.id, id));
      if (status === 'approved') {
        await tx.insert(schema.qrCodes).values({ businessId: id, type: 'static', version: b.qrVersion });
        const [basic] = await tx.select().from(schema.subscriptionPlans).where(eq(schema.subscriptionPlans.code, 'BASIC'));
        const [existing] = await tx.select().from(schema.businessSubscriptions).where(eq(schema.businessSubscriptions.businessId, id));
        if (basic && !existing) {
          const end = new Date(); end.setUTCMonth(end.getUTCMonth() + 1);
          await tx.insert(schema.businessSubscriptions).values({ businessId: id, planId: basic.id, status: 'active', priceMinor: basic.prices[b.currency] ?? 0, currency: b.currency, periodStart: new Date(), periodEnd: end });
        }
      }
    });
    await audit(u.id, `business.${status}`, 'business', id, { note: d.note }, ipOf(req));
    if (status !== 'under_review') {
      const text = { approved: `${b.name} is approved. You can now publish products and accept GAMBER payments.`, rejected: `${b.name} was not approved: ${d.note}`, info_required: `More information is needed for ${b.name}: ${d.note}` }[status];
      await notify(b.ownerId, { type: `business_${status}`, title: status === 'approved' ? 'Business approved' : 'Business application update', body: text, link: `/business/${id}`, channels: ['email', 'sms'] });
    }
    return { status };
  }

  @Perms('businesses.manage') @Post('admin/businesses/:id/status')
  async setStatus(@Param('id') id: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const d = parse(z.object({ action: z.enum(['suspend', 'reactivate']), reason: z.string().trim().min(3) }), body);
    const [b] = await db.update(schema.businesses).set({ status: d.action === 'suspend' ? 'suspended' : 'approved', reviewNote: d.reason }).where(eq(schema.businesses.id, id)).returning();
    if (!b) throw notFound('Business');
    await audit(u.id, `business.${d.action}`, 'business', id, { reason: d.reason }, ipOf(req));
    await notify(b.ownerId, { type: `business_${d.action}`, title: d.action === 'suspend' ? 'Business suspended' : 'Business reactivated', body: d.reason });
    return { status: b.status };
  }

  @Perms('businesses.review') @Post('admin/businesses/:id/financial')
  async financial(@Param('id') id: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const d = parse(z.object({ status: z.enum(['verified', 'rejected']) }), body);
    await db.update(schema.businessSensitive).set({ financialStatus: d.status, financialVerifiedAt: d.status === 'verified' ? new Date() : null }).where(eq(schema.businessSensitive.businessId, id));
    await audit(u.id, `business.financial_${d.status}`, 'business', id, {}, ipOf(req));
    return { ok: true };
  }
}
