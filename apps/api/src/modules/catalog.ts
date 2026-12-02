/** Phase 3: products, services, marketplace browsing, cart, orders, service bookings, reviews. */
import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db/db';
import { CurrentUser, Public, type AuthUser } from '../common/auth';
import { bad, forbidden, ipOf, notFound, paged, parse, zMoneyMajor, zPage } from '../common/http';
import { randomCode } from '../common/crypto';
import { audit } from '../core/core';
import { storeFile, type UploadedFile as UF } from '../core/files';
import { notify, notifyBusiness } from '../core/notify';
import { activeMembership, assertBusinessAccess, requireActiveMember } from './access';
import { displayPrice, loadDiscountRules, quote } from './pricing';
import { cancelIntent, createIntent, registerIntentHooks, requestRefund } from './payments';

const upload = FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } });

const ProductSchema = z.object({
  name: z.string().trim().min(2).max(150), description: z.string().trim().max(3000).optional(), sku: z.string().trim().max(60).optional(),
  price: zMoneyMajor, stock: z.coerce.number().int().min(0).max(1_000_000), status: z.enum(['active', 'draft', 'archived']).default('active'),
  categoryId: z.string().uuid().optional(),
});
const ServiceSchema = z.object({
  name: z.string().trim().min(2).max(150), description: z.string().trim().max(3000).optional(), price: zMoneyMajor,
  durationMinutes: z.coerce.number().int().min(5).max(1440).default(30), status: z.enum(['active', 'draft', 'archived']).default('active'),
});

/* ───────────── Order payment hooks ───────────── */
async function restock(tx: any, orderId: string) {
  const items = await tx.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  for (const it of items) await tx.update(schema.products).set({ stock: sql`${schema.products.stock} + ${it.quantity}` }).where(eq(schema.products.id, it.productId));
}
registerIntentHooks('order', {
  async onSuccess(tx, i, after) {
    const [o] = await tx.update(schema.orders).set({ status: 'paid', updatedAt: new Date() }).where(eq(schema.orders.id, i.orderId!)).returning();
    after.push(async () => {
      await notifyBusiness(o.businessId, 'orders.manage', { type: 'new_order', title: 'New paid order', body: `Order ${o.orderNumber}: ${o.currency} ${(o.totalMinor / 100).toFixed(2)}.`, link: `/business/${o.businessId}/orders` });
      await notify(o.userId, { type: 'purchase_confirmation', title: 'Order confirmed', body: `Order ${o.orderNumber} is paid and sent to the business.`, link: `/member/orders/${o.id}` });
    });
  },
  async onClosed(tx, i) {
    const [o] = await tx.select().from(schema.orders).where(eq(schema.orders.id, i.orderId!)).for('update');
    if (o?.status === 'pending_payment') {
      await tx.update(schema.orders).set({ status: 'cancelled', cancelledAt: new Date() }).where(eq(schema.orders.id, o.id));
      await restock(tx, o.id);
    }
  },
  async onRefund(tx, i, _amount, full) {
    if (full) await tx.update(schema.orders).set({ status: 'refunded', updatedAt: new Date() }).where(eq(schema.orders.id, i.orderId!));
  },
});

async function productCards(rows: { p: typeof schema.products.$inferSelect; b: typeof schema.businesses.$inferSelect; city: string }[], userId?: string) {
  if (!rows.length) return [];
  const level = userId ? (await activeMembership(userId))?.level ?? null : null;
  const rules = await loadDiscountRules();
  const images = await db.select().from(schema.productImages).where(inArray(schema.productImages.productId, rows.map((r) => r.p.id))).orderBy(asc(schema.productImages.sort));
  return Promise.all(rows.map(async ({ p, b, city }) => ({
    id: p.id, name: p.name, description: p.description, currency: p.currency, stock: p.stock, status: p.status,
    available: p.status === 'active' && p.stock > 0, categoryId: p.categoryId,
    images: images.filter((i) => i.productId === p.id).map((i) => i.fileId),
    business: { id: b.id, name: b.name, slug: b.slug, city, address: b.address, lat: b.lat, lng: b.lng },
    pricing: await displayPrice(db, level, b, p.id, p.priceMinor, rules), memberLevel: level,
  })));
}

const productSelect = { p: schema.products, b: schema.businesses, city: schema.cities.name };

@Controller()
export class CatalogController {
  /* ───────── Business: products ───────── */
  @Get('businesses/:id/products')
  async listProducts(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await assertBusinessAccess(u, id, 'products.manage');
    const rows = await db.select().from(schema.products).where(eq(schema.products.businessId, id)).orderBy(desc(schema.products.createdAt));
    const imgs = rows.length ? await db.select().from(schema.productImages).where(inArray(schema.productImages.productId, rows.map((r) => r.id))) : [];
    const sold = await db.execute<{ product_id: string; qty: string; revenue: string }>(sql`
      select oi.product_id, sum(oi.quantity) as qty, sum(oi.line_total_minor) as revenue from order_items oi join orders o on o.id = oi.order_id
      where o.business_id = ${id} and o.status in ('paid','processing','ready','completed') group by oi.product_id`);
    return rows.map((p) => ({ ...p, images: imgs.filter((i) => i.productId === p.id).map((i) => ({ id: i.id, fileId: i.fileId })), sold: Number(sold.rows.find((s) => s.product_id === p.id)?.qty ?? 0), revenueMinor: Number(sold.rows.find((s) => s.product_id === p.id)?.revenue ?? 0) }));
  }

  @Post('businesses/:id/products')
  async createProduct(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown, @Req() req: Request) {
    const { business } = await assertBusinessAccess(u, id, 'products.manage', { requireApproved: true });
    const d = parse(ProductSchema, body);
    const [plan] = await db.select({ max: schema.subscriptionPlans.maxProducts }).from(schema.businessSubscriptions)
      .innerJoin(schema.subscriptionPlans, eq(schema.subscriptionPlans.id, schema.businessSubscriptions.planId))
      .where(and(eq(schema.businessSubscriptions.businessId, id), eq(schema.businessSubscriptions.status, 'active')));
    const [{ n }] = await db.select({ n: count() }).from(schema.products).where(and(eq(schema.products.businessId, id), sql`${schema.products.status} <> 'archived'`));
    if (plan?.max != null && n >= plan.max) throw forbidden(`Your plan allows ${plan.max} products. Upgrade to add more.`);
    const [p] = await db.insert(schema.products).values({ businessId: id, categoryId: d.categoryId ?? business.categoryId, name: d.name, description: d.description, sku: d.sku, priceMinor: d.price, currency: business.currency, stock: d.stock, status: d.status }).returning();
    await audit(u.id, 'product.created', 'product', p.id, { businessId: id, name: p.name, priceMinor: p.priceMinor }, ipOf(req));
    return p;
  }

  @Patch('businesses/:id/products/:pid')
  async updateProduct(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('pid') pid: string, @Body() body: unknown, @Req() req: Request) {
    await assertBusinessAccess(u, id, 'products.manage');
    const d = parse(ProductSchema.partial(), body);
    const { price, ...rest } = d;
    const [p] = await db.update(schema.products).set({ ...rest, ...(price !== undefined ? { priceMinor: price } : {}), updatedAt: new Date() })
      .where(and(eq(schema.products.id, pid), eq(schema.products.businessId, id))).returning();
    if (!p) throw notFound('Product');
    await audit(u.id, 'product.updated', 'product', pid, d, ipOf(req));
    return p;
  }

  @Delete('businesses/:id/products/:pid')
  async deleteProduct(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('pid') pid: string) {
    await assertBusinessAccess(u, id, 'products.manage');
    const [used] = await db.select({ id: schema.orderItems.id }).from(schema.orderItems).where(eq(schema.orderItems.productId, pid)).limit(1);
    if (used) await db.update(schema.products).set({ status: 'archived' }).where(and(eq(schema.products.id, pid), eq(schema.products.businessId, id)));
    else await db.delete(schema.products).where(and(eq(schema.products.id, pid), eq(schema.products.businessId, id)));
    await audit(u.id, used ? 'product.archived' : 'product.deleted', 'product', pid);
    return { ok: true, archived: !!used };
  }

  @Post('businesses/:id/products/:pid/images') @UseInterceptors(upload)
  async productImage(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('pid') pid: string, @UploadedFile() file: UF) {
    await assertBusinessAccess(u, id, 'products.manage');
    const [p] = await db.select().from(schema.products).where(and(eq(schema.products.id, pid), eq(schema.products.businessId, id)));
    if (!p) throw notFound('Product');
    const [{ n }] = await db.select({ n: count() }).from(schema.productImages).where(eq(schema.productImages.productId, pid));
    if (n >= 8) throw bad('A product can have up to 8 images');
    const f = await storeFile(file, { ownerUserId: u.id, visibility: 'public', purpose: 'product_image' });
    const [img] = await db.insert(schema.productImages).values({ productId: pid, fileId: f.id, sort: n }).returning();
    return img;
  }

  @Delete('businesses/:id/products/:pid/images/:imageId')
  async deleteImage(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('pid') pid: string, @Param('imageId') imageId: string) {
    await assertBusinessAccess(u, id, 'products.manage');
    await db.delete(schema.productImages).where(and(eq(schema.productImages.id, imageId), eq(schema.productImages.productId, pid)));
    return { ok: true };
  }

  /* ───────── Business: services & bookings ───────── */
  @Get('businesses/:id/services')
  async listServices(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await assertBusinessAccess(u, id, 'services.manage');
    return db.select().from(schema.services).where(eq(schema.services.businessId, id)).orderBy(desc(schema.services.createdAt));
  }

  @Post('businesses/:id/services')
  async createService(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const { business } = await assertBusinessAccess(u, id, 'services.manage', { requireApproved: true });
    const d = parse(ServiceSchema, body);
    const [s] = await db.insert(schema.services).values({ businessId: id, name: d.name, description: d.description, priceMinor: d.price, currency: business.currency, durationMinutes: d.durationMinutes, status: d.status }).returning();
    await audit(u.id, 'service.created', 'service', s.id, { businessId: id });
    return s;
  }

  @Patch('businesses/:id/services/:sid')
  async updateService(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('sid') sid: string, @Body() body: unknown) {
    await assertBusinessAccess(u, id, 'services.manage');
    const { price, ...rest } = parse(ServiceSchema.partial(), body);
    const [s] = await db.update(schema.services).set({ ...rest, ...(price !== undefined ? { priceMinor: price } : {}), updatedAt: new Date() }).where(and(eq(schema.services.id, sid), eq(schema.services.businessId, id))).returning();
    if (!s) throw notFound('Service');
    await audit(u.id, 'service.updated', 'service', sid, rest);
    return s;
  }

  @Post('businesses/:id/services/:sid/image') @UseInterceptors(upload)
  async serviceImage(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('sid') sid: string, @UploadedFile() file: UF) {
    await assertBusinessAccess(u, id, 'services.manage');
    const f = await storeFile(file, { ownerUserId: u.id, visibility: 'public', purpose: 'service_image' });
    await db.update(schema.services).set({ imageFileId: f.id }).where(and(eq(schema.services.id, sid), eq(schema.services.businessId, id)));
    return { fileId: f.id };
  }

  @Get('businesses/:id/bookings')
  async bookings(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await assertBusinessAccess(u, id, 'bookings.manage');
    return db.select({ b: schema.serviceBookings, service: schema.services.name, memberNumber: schema.memberProfiles.memberNumber, customer: schema.users.fullName })
      .from(schema.serviceBookings).innerJoin(schema.services, eq(schema.services.id, schema.serviceBookings.serviceId))
      .innerJoin(schema.users, eq(schema.users.id, schema.serviceBookings.userId)).leftJoin(schema.memberProfiles, eq(schema.memberProfiles.userId, schema.serviceBookings.userId))
      .where(eq(schema.serviceBookings.businessId, id)).orderBy(desc(schema.serviceBookings.scheduledAt)).limit(200);
  }

  @Patch('businesses/:id/bookings/:bid')
  async updateBooking(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('bid') bid: string, @Body() body: unknown) {
    await assertBusinessAccess(u, id, 'bookings.manage');
    const d = parse(z.object({ status: z.enum(['confirmed', 'completed', 'cancelled']) }), body);
    const [b] = await db.update(schema.serviceBookings).set({ status: d.status }).where(and(eq(schema.serviceBookings.id, bid), eq(schema.serviceBookings.businessId, id))).returning();
    if (!b) throw notFound('Booking');
    await notify(b.userId, { type: 'booking_update', title: `Booking ${d.status}`, body: `Your booking ${b.bookingRef} is ${d.status}.`, link: '/member/orders' });
    return b;
  }

  /* ───────── Business: orders ───────── */
  @Get('businesses/:id/orders')
  async businessOrders(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query('status') status?: string) {
    await assertBusinessAccess(u, id, 'orders.manage');
    const conds = [eq(schema.orders.businessId, id), sql`${schema.orders.status} <> 'pending_payment'`] as any[];
    if (status) conds.push(eq(schema.orders.status, status as any));
    const orders = await db.select({ o: schema.orders, memberNumber: schema.memberProfiles.memberNumber, customer: schema.users.fullName }).from(schema.orders)
      .innerJoin(schema.users, eq(schema.users.id, schema.orders.userId)).leftJoin(schema.memberProfiles, eq(schema.memberProfiles.userId, schema.orders.userId))
      .where(and(...conds)).orderBy(desc(schema.orders.createdAt)).limit(200);
    const items = orders.length ? await db.select().from(schema.orderItems).where(inArray(schema.orderItems.orderId, orders.map((o) => o.o.id))) : [];
    return orders.map(({ o, memberNumber, customer }) => ({ ...o, memberNumber, customer, deliveryAddress: o.fulfillment === 'delivery' ? o.deliveryAddress : null, items: items.filter((i) => i.orderId === o.id) }));
  }

  @Patch('businesses/:id/orders/:oid')
  async updateOrder(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('oid') oid: string, @Body() body: unknown) {
    await assertBusinessAccess(u, id, 'orders.manage');
    const d = parse(z.object({ status: z.enum(['processing', 'ready', 'completed']) }), body);
    const allowed: Record<string, string[]> = { paid: ['processing', 'ready', 'completed'], processing: ['ready', 'completed'], ready: ['completed'] };
    const [o] = await db.select().from(schema.orders).where(and(eq(schema.orders.id, oid), eq(schema.orders.businessId, id)));
    if (!o) throw notFound('Order');
    if (!allowed[o.status]?.includes(d.status)) throw bad(`Cannot move an order from ${o.status} to ${d.status}`);
    await db.update(schema.orders).set({ status: d.status, updatedAt: new Date() }).where(eq(schema.orders.id, oid));
    await notify(o.userId, { type: 'order_update', title: `Order ${o.orderNumber} ${d.status}`, body: d.status === 'ready' ? 'Your order is ready.' : `Status: ${d.status}.`, link: `/member/orders/${oid}` });
    await audit(u.id, 'order.status_changed', 'order', oid, { from: o.status, to: d.status });
    return { ok: true };
  }

  /* ───────── Public marketplace ───────── */
  @Public() @Get('market/products')
  async products(@Query() q: unknown, @CurrentUser() u?: AuthUser) {
    const d = parse(zPage.extend({
      q: z.string().max(100).optional(), categoryId: z.string().uuid().optional(), cityId: z.string().uuid().optional(), countryId: z.string().uuid().optional(), businessId: z.string().uuid().optional(),
      minPrice: zMoneyMajor.optional(), maxPrice: zMoneyMajor.optional(), sort: z.enum(['newest', 'price_asc', 'price_desc', 'name']).default('newest'), inStock: z.coerce.boolean().optional(),
    }), q);
    const conds = [eq(schema.products.status, 'active'), eq(schema.businesses.status, 'approved')] as any[];
    if (d.q) conds.push(or(ilike(schema.products.name, `%${d.q}%`), ilike(schema.products.description, `%${d.q}%`), ilike(schema.businesses.name, `%${d.q}%`)));
    if (d.categoryId) conds.push(or(eq(schema.products.categoryId, d.categoryId), eq(schema.businesses.categoryId, d.categoryId)));
    if (d.cityId) conds.push(eq(schema.businesses.cityId, d.cityId));
    if (d.countryId) conds.push(eq(schema.businesses.countryId, d.countryId));
    if (d.businessId) conds.push(eq(schema.businesses.id, d.businessId));
    if (d.minPrice !== undefined) conds.push(gte(schema.products.priceMinor, d.minPrice));
    if (d.maxPrice !== undefined) conds.push(lte(schema.products.priceMinor, d.maxPrice));
    if (d.inStock) conds.push(gt(schema.products.stock, 0));
    const order = { newest: desc(schema.products.createdAt), price_asc: asc(schema.products.priceMinor), price_desc: desc(schema.products.priceMinor), name: asc(schema.products.name) }[d.sort];
    const rows = await db.select(productSelect).from(schema.products).innerJoin(schema.businesses, eq(schema.businesses.id, schema.products.businessId))
      .innerJoin(schema.cities, eq(schema.cities.id, schema.businesses.cityId)).where(and(...conds)).orderBy(order).limit(d.pageSize).offset((d.page - 1) * d.pageSize);
    const [{ n }] = await db.select({ n: count() }).from(schema.products).innerJoin(schema.businesses, eq(schema.businesses.id, schema.products.businessId)).where(and(...conds));
    return paged(await productCards(rows, u?.id), n, d.page, d.pageSize);
  }

  @Public() @Get('market/products/:id')
  async product(@Param('id') id: string, @CurrentUser() u?: AuthUser) {
    const rows = await db.select(productSelect).from(schema.products).innerJoin(schema.businesses, eq(schema.businesses.id, schema.products.businessId))
      .innerJoin(schema.cities, eq(schema.cities.id, schema.businesses.cityId)).where(and(eq(schema.products.id, id), eq(schema.businesses.status, 'approved')));
    if (!rows.length || rows[0].p.status === 'draft') throw notFound('Product');
    const [card] = await productCards(rows, u?.id);
    return card;
  }

  @Public() @Get('market/businesses')
  async businesses(@Query() q: unknown) {
    const d = parse(zPage.extend({
      q: z.string().max(100).optional(), categoryId: z.string().uuid().optional(), kind: z.enum(['retail', 'food', 'hospital', 'hotel', 'service']).optional(),
      cityId: z.string().uuid().optional(), countryId: z.string().uuid().optional(), lat: z.coerce.number().optional(), lng: z.coerce.number().optional(), radiusKm: z.coerce.number().min(0.5).max(500).default(25),
    }), q);
    const conds = [eq(schema.businesses.status, 'approved')] as any[];
    if (d.q) conds.push(or(ilike(schema.businesses.name, `%${d.q}%`), ilike(schema.businesses.description, `%${d.q}%`)));
    if (d.categoryId) conds.push(eq(schema.businesses.categoryId, d.categoryId));
    if (d.kind) conds.push(eq(schema.businesses.kind, d.kind));
    if (d.cityId) conds.push(eq(schema.businesses.cityId, d.cityId));
    if (d.countryId) conds.push(eq(schema.businesses.countryId, d.countryId));
    const near = d.lat !== undefined && d.lng !== undefined;
    const distance = near ? sql<number>`(6371 * acos(least(1, cos(radians(${d.lat})) * cos(radians(${schema.businesses.lat})) * cos(radians(${schema.businesses.lng}) - radians(${d.lng})) + sin(radians(${d.lat})) * sin(radians(${schema.businesses.lat})))))` : sql<number>`null`;
    if (near) conds.push(sql`${schema.businesses.lat} is not null`, sql`${distance} <= ${d.radiusKm}`);
    const rows = await db.select({ b: schema.businesses, category: schema.categories.name, city: schema.cities.name, distanceKm: distance }).from(schema.businesses)
      .innerJoin(schema.categories, eq(schema.categories.id, schema.businesses.categoryId)).innerJoin(schema.cities, eq(schema.cities.id, schema.businesses.cityId))
      .where(and(...conds)).orderBy(near ? asc(distance) : desc(schema.businesses.ratingAvg)).limit(d.pageSize).offset((d.page - 1) * d.pageSize);
    const [{ n }] = await db.select({ n: count() }).from(schema.businesses).where(and(...conds));
    const rules = await loadDiscountRules();
    const items = await Promise.all(rows.map(async (r) => {
      const p = await displayPrice(db, null, r.b, null, 10_000, rules);
      return {
        id: r.b.id, name: r.b.name, slug: r.b.slug, kind: r.b.kind, category: r.category, city: r.city, address: r.b.address, district: r.b.district,
        lat: r.b.lat, lng: r.b.lng, logoFileId: r.b.logoFileId, coverFileId: r.b.coverFileId, description: r.b.description, ratingAvg: Number(r.b.ratingAvg),
        ratingCount: r.b.ratingCount, currency: r.b.currency, standardBps: p.standardBps, vipBps: p.vipBps, vipPrivileges: r.b.vipPrivileges,
        distanceKm: r.distanceKm != null ? Math.round(Number(r.distanceKm) * 10) / 10 : null,
      };
    }));
    return paged(items, n, d.page, d.pageSize);
  }

  @Public() @Get('market/businesses/:slug')
  async business(@Param('slug') slug: string, @CurrentUser() u?: AuthUser) {
    const isUuid = /^[0-9a-f-]{36}$/.test(slug);
    const [r] = await db.select({ b: schema.businesses, category: schema.categories, city: schema.cities.name, country: schema.countries.name }).from(schema.businesses)
      .innerJoin(schema.categories, eq(schema.categories.id, schema.businesses.categoryId)).innerJoin(schema.cities, eq(schema.cities.id, schema.businesses.cityId))
      .innerJoin(schema.countries, eq(schema.countries.id, schema.businesses.countryId))
      .where(and(isUuid ? eq(schema.businesses.id, slug) : eq(schema.businesses.slug, slug), eq(schema.businesses.status, 'approved')));
    if (!r) throw notFound('Business');
    const b = r.b;
    const products = await this.products({ businessId: b.id, pageSize: 100 }, u);
    const services = await db.select().from(schema.services).where(and(eq(schema.services.businessId, b.id), eq(schema.services.status, 'active')));
    const reviews = await db.select({ r: schema.reviews, name: schema.users.fullName }).from(schema.reviews).innerJoin(schema.users, eq(schema.users.id, schema.reviews.userId))
      .where(eq(schema.reviews.businessId, b.id)).orderBy(desc(schema.reviews.createdAt)).limit(30);
    const images = await db.select().from(schema.businessImages).where(eq(schema.businessImages.businessId, b.id));
    const rules = await loadDiscountRules();
    const level = u ? (await activeMembership(u.id))?.level ?? null : null;
    const p = await displayPrice(db, level, b, null, 10_000, rules);
    return {
      id: b.id, name: b.name, slug: b.slug, kind: b.kind, category: r.category, city: r.city, country: r.country, district: b.district, address: b.address,
      lat: b.lat, lng: b.lng, phone: b.phone, email: b.email, description: b.description, currency: b.currency, logoFileId: b.logoFileId, coverFileId: b.coverFileId,
      gallery: images.map((i) => i.fileId), vipPrivileges: b.vipPrivileges, ratingAvg: Number(b.ratingAvg), ratingCount: b.ratingCount,
      checkInTime: b.checkInTime, checkOutTime: b.checkOutTime, houseRules: b.houseRules, facilities: b.facilities,
      discounts: { standardBps: p.standardBps, vipBps: p.vipBps, memberLevel: level },
      products: products.items,
      services: await Promise.all(services.map(async (s) => ({ ...s, pricing: await displayPrice(db, level, b, null, s.priceMinor, rules) }))),
      reviews: reviews.map((x) => ({ ...x.r, name: x.name.split(' ')[0] })),
      directionsUrl: b.lat && b.lng ? `https://www.google.com/maps/dir/?api=1&destination=${b.lat},${b.lng}` : null,
    };
  }

  @Public() @Get('market/home')
  async home(@Query('cityId') cityId?: string) {
    const now = new Date();
    const ads = await db.select({ a: schema.adCampaigns, p: schema.adPackages, b: schema.businesses }).from(schema.adCampaigns)
      .innerJoin(schema.adPackages, eq(schema.adPackages.id, schema.adCampaigns.packageId)).innerJoin(schema.businesses, eq(schema.businesses.id, schema.adCampaigns.businessId))
      .where(and(eq(schema.adCampaigns.status, 'approved'), lte(schema.adCampaigns.startsAt, now), gte(schema.adCampaigns.endsAt, now), eq(schema.businesses.status, 'approved'),
        cityId ? or(sql`${schema.adCampaigns.cityId} is null`, eq(schema.adCampaigns.cityId, cityId)) : undefined));
    const featured = await this.businesses({ pageSize: 8, cityId });
    const stats = await db.execute(sql`select c.id, c.name, c.code, count(b.id)::int as businesses from cities c left join businesses b on b.city_id = c.id and b.status = 'approved' where c.active group by c.id order by c.name`);
    return {
      sponsored: ads.map(({ a, p, b }) => ({ id: a.id, title: a.title, body: a.body, placement: p.placement, imageFileId: a.imageFileId, productId: a.productId, business: { id: b.id, name: b.name, slug: b.slug } })),
      featured: featured.items, cities: stats.rows,
    };
  }

  @Post('market/businesses/:id/reviews')
  async review(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const d = parse(z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1000).optional() }), body);
    await requireActiveMember(u.id);
    const [paid] = await db.select({ id: schema.paymentIntents.id }).from(schema.paymentIntents)
      .where(and(eq(schema.paymentIntents.businessId, id), eq(schema.paymentIntents.payerUserId, u.id), inArray(schema.paymentIntents.status, ['succeeded', 'partially_refunded']))).limit(1);
    if (!paid) throw forbidden('You can review a business after purchasing from it');
    await db.transaction(async (tx) => {
      await tx.insert(schema.reviews).values({ businessId: id, userId: u.id, rating: d.rating, comment: d.comment })
        .onConflictDoUpdate({ target: [schema.reviews.businessId, schema.reviews.userId], set: { rating: d.rating, comment: d.comment, createdAt: new Date() } });
      await tx.execute(sql`update businesses set rating_avg = (select round(avg(rating)::numeric, 2) from reviews where business_id = ${id}), rating_count = (select count(*) from reviews where business_id = ${id}) where id = ${id}`);
    });
    return { ok: true };
  }

  @Post('market/services/:id/book')
  async bookService(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const d = parse(z.object({ scheduledAt: z.coerce.date(), note: z.string().trim().max(500).optional() }), body);
    await requireActiveMember(u.id);
    const [s] = await db.select().from(schema.services).where(and(eq(schema.services.id, id), eq(schema.services.status, 'active')));
    if (!s) throw notFound('Service');
    if (d.scheduledAt < new Date()) throw bad('Choose a future time');
    const [b] = await db.insert(schema.serviceBookings).values({ bookingRef: `SRV-${randomCode(8)}`, serviceId: id, businessId: s.businessId, userId: u.id, scheduledAt: d.scheduledAt, note: d.note }).returning();
    await notifyBusiness(s.businessId, 'bookings.manage', { type: 'new_booking', title: 'New service booking', body: `${s.name} on ${d.scheduledAt.toISOString().slice(0, 16).replace('T', ' ')}`, link: `/business/${s.businessId}/services` });
    return b;
  }

  @Get('bookings')
  async myBookings(@CurrentUser() u: AuthUser) {
    return db.select({ b: schema.serviceBookings, service: schema.services.name, business: schema.businesses.name }).from(schema.serviceBookings)
      .innerJoin(schema.services, eq(schema.services.id, schema.serviceBookings.serviceId)).innerJoin(schema.businesses, eq(schema.businesses.id, schema.serviceBookings.businessId))
      .where(eq(schema.serviceBookings.userId, u.id)).orderBy(desc(schema.serviceBookings.scheduledAt));
  }

  /* ───────── Cart ───────── */
  @Get('cart')
  async cart(@CurrentUser() u: AuthUser) {
    const rows = await db.select({ c: schema.cartItems, p: schema.products, b: schema.businesses }).from(schema.cartItems)
      .innerJoin(schema.products, eq(schema.products.id, schema.cartItems.productId)).innerJoin(schema.businesses, eq(schema.businesses.id, schema.products.businessId))
      .where(eq(schema.cartItems.userId, u.id)).orderBy(asc(schema.cartItems.createdAt));
    const groups = new Map<string, { business: typeof rows[number]['b']; items: typeof rows }>();
    for (const r of rows) {
      if (!groups.has(r.b.id)) groups.set(r.b.id, { business: r.b, items: [] });
      groups.get(r.b.id)!.items.push(r);
    }
    const out = [];
    for (const g of groups.values()) {
      const q = await quote(db, u.id, g.business, g.items.map((i) => ({ productId: i.p.id, amountMinor: i.p.priceMinor * i.c.quantity })));
      out.push({
        business: { id: g.business.id, name: g.business.name, slug: g.business.slug, currency: g.business.currency, open: g.business.status === 'approved' },
        items: g.items.map((i, n) => ({ productId: i.p.id, name: i.p.name, quantity: i.c.quantity, unitPriceMinor: i.p.priceMinor, stock: i.p.stock, available: i.p.status === 'active' && i.p.stock >= i.c.quantity, lineOriginalMinor: q.lines[n].originalMinor, lineDiscountMinor: q.lines[n].discountMinor, lineFinalMinor: q.lines[n].finalMinor })),
        currency: q.currency, originalMinor: q.originalMinor, discountMinor: q.discountMinor, finalMinor: q.finalMinor, level: q.level,
      });
    }
    return { groups: out, count: rows.reduce((s, r) => s + r.c.quantity, 0) };
  }

  @Post('cart')
  async addToCart(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const d = parse(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(100).default(1) }), body);
    const [p] = await db.select({ p: schema.products, status: schema.businesses.status }).from(schema.products).innerJoin(schema.businesses, eq(schema.businesses.id, schema.products.businessId)).where(eq(schema.products.id, d.productId));
    if (!p || p.p.status !== 'active' || p.status !== 'approved') throw notFound('Product');
    await db.insert(schema.cartItems).values({ userId: u.id, productId: d.productId, quantity: d.quantity })
      .onConflictDoUpdate({ target: [schema.cartItems.userId, schema.cartItems.productId], set: { quantity: sql`least(100, ${schema.cartItems.quantity} + ${d.quantity})` } });
    return this.cart(u);
  }

  @Patch('cart/:productId')
  async setQty(@CurrentUser() u: AuthUser, @Param('productId') productId: string, @Body() body: unknown) {
    const d = parse(z.object({ quantity: z.number().int().min(0).max(100) }), body);
    if (d.quantity === 0) await db.delete(schema.cartItems).where(and(eq(schema.cartItems.userId, u.id), eq(schema.cartItems.productId, productId)));
    else await db.update(schema.cartItems).set({ quantity: d.quantity }).where(and(eq(schema.cartItems.userId, u.id), eq(schema.cartItems.productId, productId)));
    return this.cart(u);
  }

  @Delete('cart/:productId')
  async removeFromCart(@CurrentUser() u: AuthUser, @Param('productId') productId: string) {
    await db.delete(schema.cartItems).where(and(eq(schema.cartItems.userId, u.id), eq(schema.cartItems.productId, productId)));
    return this.cart(u);
  }

  /* ───────── Orders ───────── */
  /** Creates one order + payment intent for a business's items in the cart. Stock is reserved atomically. */
  @Post('orders/checkout')
  async checkout(@CurrentUser() u: AuthUser, @Body() body: unknown, @Req() req: Request) {
    const d = parse(z.object({ businessId: z.string().uuid(), fulfillment: z.enum(['pickup', 'delivery']).default('pickup'), deliveryAddress: z.string().trim().max(300).optional(), note: z.string().trim().max(500).optional() }), body);
    if (d.fulfillment === 'delivery' && !d.deliveryAddress) throw bad('Enter a delivery address');
    const m = await requireActiveMember(u.id);
    const result = await db.transaction(async (tx) => {
      const [business] = await tx.select().from(schema.businesses).where(eq(schema.businesses.id, d.businessId));
      if (!business || business.status !== 'approved') throw bad('This business is not accepting orders');
      const items = await tx.select({ c: schema.cartItems, p: schema.products }).from(schema.cartItems).innerJoin(schema.products, eq(schema.products.id, schema.cartItems.productId))
        .where(and(eq(schema.cartItems.userId, u.id), eq(schema.products.businessId, d.businessId)));
      if (!items.length) throw bad('Your cart has no items from this business');
      for (const it of items) {
        if (it.p.status !== 'active') throw bad(`${it.p.name} is no longer available`);
        const res = await tx.update(schema.products).set({ stock: sql`${schema.products.stock} - ${it.c.quantity}` })
          .where(and(eq(schema.products.id, it.p.id), gte(schema.products.stock, it.c.quantity))).returning({ id: schema.products.id });
        if (!res.length) throw bad(`Only ${it.p.stock} × ${it.p.name} in stock`);
      }
      const q = await quote(tx, u.id, business, items.map((i) => ({ productId: i.p.id, amountMinor: i.p.priceMinor * i.c.quantity })));
      const [order] = await tx.insert(schema.orders).values({
        orderNumber: `ORD-${randomCode(8)}`, userId: u.id, businessId: business.id, currency: business.currency, subtotalMinor: q.originalMinor,
        discountMinor: q.discountMinor, totalMinor: q.finalMinor, fulfillment: d.fulfillment, deliveryAddress: d.deliveryAddress, note: d.note,
      }).returning();
      await tx.insert(schema.orderItems).values(items.map((it, n) => ({ orderId: order.id, productId: it.p.id, name: it.p.name, unitPriceMinor: it.p.priceMinor, quantity: it.c.quantity, discountMinor: q.lines[n].discountMinor, lineTotalMinor: q.lines[n].finalMinor })));
      const intent = await createIntent(tx, { kind: 'order', source: 'online', status: 'awaiting_member', payerUserId: u.id, business, currency: business.currency, originalMinor: q.originalMinor, discountMinor: q.discountMinor, discountBps: q.bps, ruleIds: q.ruleIds, level: m.level, description: `Order ${order.orderNumber} at ${business.name}`, links: { orderId: order.id }, ttlMinutes: 30 });
      await tx.update(schema.orders).set({ paymentIntentId: intent.id }).where(eq(schema.orders.id, order.id));
      await tx.delete(schema.cartItems).where(and(eq(schema.cartItems.userId, u.id), inArray(schema.cartItems.productId, items.map((i) => i.p.id))));
      return { order, intent };
    });
    await audit(u.id, 'order.created', 'order', result.order.id, { total: result.order.totalMinor }, ipOf(req));
    return { order: result.order, paymentReference: result.intent.reference };
  }

  @Get('orders')
  async myOrders(@CurrentUser() u: AuthUser) {
    const orders = await db.select({ o: schema.orders, business: schema.businesses.name, reference: schema.paymentIntents.reference }).from(schema.orders)
      .innerJoin(schema.businesses, eq(schema.businesses.id, schema.orders.businessId)).leftJoin(schema.paymentIntents, eq(schema.paymentIntents.id, schema.orders.paymentIntentId))
      .where(eq(schema.orders.userId, u.id)).orderBy(desc(schema.orders.createdAt)).limit(200);
    const items = orders.length ? await db.select().from(schema.orderItems).where(inArray(schema.orderItems.orderId, orders.map((o) => o.o.id))) : [];
    return orders.map(({ o, business, reference }) => ({ ...o, business, paymentReference: reference, items: items.filter((i) => i.orderId === o.id) }));
  }

  @Get('orders/:id')
  async order(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const all = await this.myOrders(u);
    const o = all.find((x) => x.id === id);
    if (!o) throw notFound('Order');
    return o;
  }

  /** Members may cancel unpaid orders, or paid orders the business has not started; paid ones are refunded. */
  @Post('orders/:id/cancel')
  async cancel(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const [o] = await db.select().from(schema.orders).where(and(eq(schema.orders.id, id), eq(schema.orders.userId, u.id)));
    if (!o) throw notFound('Order');
    if (o.status === 'pending_payment') {
      await db.transaction((tx) => cancelIntent(tx, o.paymentIntentId!, 'Order cancelled by customer'));
      return { status: 'cancelled' };
    }
    if (o.status === 'paid') {
      const [i] = await db.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.id, o.paymentIntentId!));
      await db.update(schema.orders).set({ status: 'cancelled', cancelledAt: new Date() }).where(eq(schema.orders.id, id));
      await db.transaction((tx) => restock(tx, id));
      // Eligible cancellation: refund is processed automatically (system actor = the customer request, logged).
      await requestRefund(i, i.finalMinor - i.refundedMinor, 'Order cancelled by customer before processing', u, true);
      await notifyBusiness(o.businessId, 'orders.manage', { type: 'order_cancelled', title: 'Order cancelled', body: `${o.orderNumber} was cancelled and refunded.` });
      return { status: 'cancelled', refunded: true };
    }
    throw bad('This order is already being prepared and can no longer be cancelled. Contact support.');
  }
}
