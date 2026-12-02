/** Countries, cities, districts, currencies, exchange rates, categories (public reads + admin management). */
import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db/db';
import { CurrentUser, Perms, Public, type AuthUser } from '../common/auth';
import { bad, ipOf, notFound, parse, zCurrency } from '../common/http';
import { audit, currentRate } from '../core/core';
import { config } from '../config';

@Controller()
export class GeoController {
  @Public() @Get('geo')
  async all() {
    const [countries, cities, districts, currencies, categories] = await Promise.all([
      db.select().from(schema.countries).orderBy(asc(schema.countries.name)),
      db.select().from(schema.cities).orderBy(asc(schema.cities.name)),
      db.select().from(schema.districts).orderBy(asc(schema.districts.name)),
      db.select().from(schema.currencies),
      db.select().from(schema.categories).orderBy(asc(schema.categories.sort)),
    ]);
    const rates: Record<string, string> = {};
    for (const c of currencies) { try { rates[c.code] = (await currentRate(c.code)).usdPerUnit; } catch { /* rate not configured */ } }
    return {
      countries: countries.filter((c) => c.active).map(({ bnplLicenseRef, ...c }) => c),
      cities: cities.filter((c) => c.active), districts, currencies: currencies.filter((c) => c.active),
      categories: categories.filter((c) => c.active), rates,
    };
  }

  /* ───── Admin: countries & regulated-service switches ───── */
  @Perms('geo.manage') @Get('admin/geo')
  async adminAll() {
    return {
      countries: await db.select().from(schema.countries),
      cities: await db.select().from(schema.cities),
      districts: await db.select().from(schema.districts),
    };
  }

  @Perms('geo.manage') @Post('admin/countries')
  async addCountry(@Body() body: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const d = parse(z.object({ code: z.string().length(2).toUpperCase(), name: z.string().min(2), defaultCurrency: zCurrency, phonePrefix: z.string().regex(/^\+\d{1,4}$/) }), body);
    const [c] = await db.insert(schema.countries).values(d).returning();
    await audit(u.id, 'country.created', 'country', c.id, d, ipOf(req));
    return c;
  }

  @Perms('geo.manage') @Patch('admin/countries/:id')
  async updateCountry(@Param('id') id: string, @Body() body: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const d = parse(z.object({
      name: z.string().min(2).optional(), active: z.boolean().optional(),
      bnplMode: z.enum(['disabled', 'sandbox', 'live']).optional(), bnplLicenseRef: z.string().max(200).nullable().optional(),
      paymentsMode: z.enum(['sandbox', 'live']).optional(),
    }), body);
    const [current] = await db.select().from(schema.countries).where(eq(schema.countries.id, id));
    if (!current) throw notFound('Country');
    // Regulated services can only go live with a recorded licence and an explicit deployment-level switch.
    if (d.bnplMode === 'live') {
      if (!config.ALLOW_LIVE_FINANCIAL_SERVICES) throw bad('Live BNPL is blocked: ALLOW_LIVE_FINANCIAL_SERVICES is not enabled for this deployment');
      if (!(d.bnplLicenseRef ?? current.bnplLicenseRef)) throw bad('Record the credit/BNPL licence or authorisation reference before going live');
    }
    if (d.paymentsMode === 'live' && !config.ALLOW_LIVE_FINANCIAL_SERVICES) throw bad('Live payments are blocked: ALLOW_LIVE_FINANCIAL_SERVICES is not enabled for this deployment');
    const [c] = await db.update(schema.countries).set(d).where(eq(schema.countries.id, id)).returning();
    await audit(u.id, 'country.updated', 'country', id, d, ipOf(req));
    return c;
  }

  @Perms('geo.manage') @Post('admin/cities')
  async addCity(@Body() body: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const d = parse(z.object({ countryId: z.string().uuid(), code: z.string().min(3).max(4).toUpperCase(), name: z.string().min(2), lat: z.number().optional(), lng: z.number().optional() }), body);
    const [c] = await db.insert(schema.cities).values(d).returning();
    await audit(u.id, 'city.created', 'city', c.id, d, ipOf(req));
    return c;
  }

  @Perms('geo.manage') @Patch('admin/cities/:id')
  async updateCity(@Param('id') id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const d = parse(z.object({ name: z.string().min(2).optional(), active: z.boolean().optional(), lat: z.number().optional(), lng: z.number().optional() }), body);
    const [c] = await db.update(schema.cities).set(d).where(eq(schema.cities.id, id)).returning();
    await audit(u.id, 'city.updated', 'city', id, d);
    return c;
  }

  @Perms('geo.manage') @Post('admin/districts')
  async addDistrict(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    const d = parse(z.object({ cityId: z.string().uuid(), name: z.string().min(2) }), body);
    const [r] = await db.insert(schema.districts).values(d).returning();
    await audit(u.id, 'district.created', 'district', r.id, d);
    return r;
  }

  /* ───── Currencies & exchange rates ───── */
  @Perms('fx.manage') @Get('admin/fx')
  async rates(@Query('currency') currency?: string) {
    const q = db.select().from(schema.exchangeRates).orderBy(desc(schema.exchangeRates.effectiveAt)).limit(200);
    const rows = currency ? await q.where(eq(schema.exchangeRates.currency, currency)) : await q;
    return { currencies: await db.select().from(schema.currencies), rates: rows, provider: config.FX_PROVIDER };
  }

  /** Rates are append-only; history is never modified so past transactions keep their recorded rate. */
  @Perms('fx.manage') @Post('admin/fx')
  async addRate(@Body() body: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    // Accepts either "USD per unit" or the more familiar "units per USD" (e.g. 1 USD = 129.5 KES).
    const raw = parse(z.object({
      currency: z.enum(['SOS', 'KES']),
      usdPerUnit: z.string().regex(/^\d+(\.\d{1,12})?$/).optional(),
      unitsPerUsd: z.coerce.number().positive().optional(),
    }).refine((v) => !!v.usdPerUnit !== !!v.unitsPerUsd, 'Provide exactly one of usdPerUnit or unitsPerUsd'), body);
    const d = { currency: raw.currency, usdPerUnit: raw.usdPerUnit ?? (1 / raw.unitsPerUsd!).toFixed(12) };
    if (!(Number(d.usdPerUnit) > 0)) throw bad('Rate must be positive');
    const [r] = await db.insert(schema.exchangeRates).values({ currency: d.currency, usdPerUnit: d.usdPerUnit, source: 'manual', createdBy: u.id }).returning();
    await audit(u.id, 'fx.rate_added', 'exchange_rate', r.id, { currency: d.currency, usdPerUnit: d.usdPerUnit }, ipOf(req));
    return r;
  }

  @Perms('fx.manage') @Patch('admin/currencies/:code')
  async updateCurrency(@Param('code') code: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const d = parse(z.object({ active: z.boolean().optional(), name: z.string().optional(), symbol: z.string().optional() }), body);
    if (code === 'USD' && d.active === false) throw bad('USD is the reporting currency and cannot be disabled');
    const [r] = await db.update(schema.currencies).set(d).where(eq(schema.currencies.code, code)).returning();
    await audit(u.id, 'currency.updated', 'currency', code, d);
    return r;
  }

  /* ───── Categories ───── */
  @Perms('categories.manage') @Post('admin/categories')
  async addCategory(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    const d = parse(z.object({ slug: z.string().regex(/^[a-z0-9-]+$/), name: z.string().min(2), kind: z.enum(['retail', 'food', 'hospital', 'hotel', 'service']), icon: z.string().optional(), sort: z.number().int().optional() }), body);
    const [r] = await db.insert(schema.categories).values(d).returning();
    await audit(u.id, 'category.created', 'category', r.id, d);
    return r;
  }

  @Perms('categories.manage') @Patch('admin/categories/:id')
  async updateCategory(@Param('id') id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const d = parse(z.object({ name: z.string().min(2).optional(), active: z.boolean().optional(), icon: z.string().optional(), sort: z.number().int().optional() }), body);
    const [r] = await db.update(schema.categories).set(d).where(eq(schema.categories.id, id)).returning();
    await audit(u.id, 'category.updated', 'category', id, d);
    return r;
  }
}
