/** Phase 7: hotels – room types, rooms, availability, reservations, guests, analytics. */
import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db/db';
import { CurrentUser, Public, type AuthUser } from '../common/auth';
import { bad, conflict, ipOf, notFound, parse, zDate, zMoneyMajor } from '../common/http';
import { randomCode } from '../common/crypto';
import { audit } from '../core/core';
import { storeFile, type UploadedFile as UF } from '../core/files';
import { notify, notifyBusiness } from '../core/notify';
import { nightsBetween } from '../domain/rules';
import { activeMembership, assertBusinessAccess, requireActiveMember } from './access';
import { displayPrice, loadDiscountRules, quote } from './pricing';
import { cancelIntent, createIntent, registerIntentHooks, requestRefund } from './payments';

const upload = FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } });
const ACTIVE = ['pending', 'confirmed', 'checked_in'] as const;

registerIntentHooks('hotel', {
  async onSuccess(tx, i, after) {
    const [r] = await tx.update(schema.reservations).set({ status: 'confirmed', updatedAt: new Date() }).where(eq(schema.reservations.id, i.reservationId!)).returning();
    after.push(async () => {
      await notify(r.userId, { type: 'hotel_booking_confirmation', title: 'Hotel booking confirmed', body: `Booking ${r.bookingRef}: ${r.checkIn} → ${r.checkOut} (${r.nights} night${r.nights > 1 ? 's' : ''}).`, link: `/member/reservations/${r.id}`, channels: ['sms', 'email'] });
      await notifyBusiness(r.businessId, 'reservations.manage', { type: 'new_booking', title: 'New paid reservation', body: `${r.bookingRef}: ${r.checkIn} → ${r.checkOut}`, link: `/business/${r.businessId}/reservations` });
    });
  },
  async onClosed(tx, i) {
    // Unpaid online reservations release the room when the payment window closes.
    await tx.update(schema.reservations).set({ status: 'cancelled', updatedAt: new Date() }).where(and(eq(schema.reservations.id, i.reservationId!), eq(schema.reservations.status, 'pending'), eq(schema.reservations.paymentIntentId, i.id)));
  },
  async onRefund(tx, i, _amt, full) {
    if (full) await tx.update(schema.reservations).set({ status: 'cancelled', updatedAt: new Date() }).where(eq(schema.reservations.id, i.reservationId!));
  },
});

async function assertHotel(u: AuthUser, id: string, perm: string) {
  const a = await assertBusinessAccess(u, id, perm);
  if (a.business.kind !== 'hotel') throw bad('This business is not a hotel');
  return a;
}

/** Free physical rooms of a type for [checkIn, checkOut). */
async function freeRooms(conn: any, roomTypeId: string, checkIn: string, checkOut: string) {
  const r = await conn.execute(sql`
    select r.id, r.number from rooms r where r.room_type_id = ${roomTypeId} and r.status = 'available'
    and not exists (select 1 from reservations x where x.room_id = r.id and x.status in ('pending','confirmed','checked_in')
      and daterange(x.check_in, x.check_out, '[)') && daterange(${checkIn}::date, ${checkOut}::date, '[)'))
    order by r.number`);
  return r.rows as { id: string; number: string }[];
}

const RoomTypeSchema = z.object({
  name: z.string().trim().min(2).max(100), description: z.string().trim().max(2000).optional(), price: zMoneyMajor,
  capacity: z.coerce.number().int().min(1).max(20), facilities: z.array(z.string().trim().max(60)).max(30).default([]), status: z.enum(['active', 'inactive']).default('active'),
});

@Controller()
export class HotelsController {
  /* ───── Management ───── */
  @Get('businesses/:id/room-types')
  async roomTypes(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await assertHotel(u, id, 'rooms.manage').catch(() => assertHotel(u, id, 'reservations.manage'));
    const types = await db.select().from(schema.roomTypes).where(eq(schema.roomTypes.businessId, id)).orderBy(asc(schema.roomTypes.priceMinor));
    const rooms = await db.select().from(schema.rooms).where(eq(schema.rooms.businessId, id)).orderBy(asc(schema.rooms.number));
    return types.map((t) => ({ ...t, rooms: rooms.filter((r) => r.roomTypeId === t.id) }));
  }

  @Post('businesses/:id/room-types')
  async addRoomType(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const { business } = await assertHotel(u, id, 'rooms.manage');
    const { price, ...d } = parse(RoomTypeSchema, body);
    const [t] = await db.insert(schema.roomTypes).values({ ...d, businessId: id, priceMinor: price, currency: business.currency }).returning();
    await audit(u.id, 'room_type.created', 'room_type', t.id, d);
    return t;
  }

  @Patch('businesses/:id/room-types/:tid')
  async updateRoomType(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('tid') tid: string, @Body() body: unknown) {
    await assertHotel(u, id, 'rooms.manage');
    const { price, ...d } = parse(RoomTypeSchema.partial(), body);
    const [t] = await db.update(schema.roomTypes).set({ ...d, ...(price !== undefined ? { priceMinor: price } : {}) }).where(and(eq(schema.roomTypes.id, tid), eq(schema.roomTypes.businessId, id))).returning();
    if (!t) throw notFound('Room type');
    await audit(u.id, 'room_type.updated', 'room_type', tid, d);
    return t;
  }

  @Post('businesses/:id/room-types/:tid/images') @UseInterceptors(upload)
  async roomImage(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('tid') tid: string, @UploadedFile() file: UF) {
    await assertHotel(u, id, 'rooms.manage');
    const [t] = await db.select().from(schema.roomTypes).where(and(eq(schema.roomTypes.id, tid), eq(schema.roomTypes.businessId, id)));
    if (!t) throw notFound('Room type');
    if (t.imageFileIds.length >= 10) throw bad('Up to 10 photos per room type');
    const f = await storeFile(file, { ownerUserId: u.id, visibility: 'public', purpose: 'room_image' });
    await db.update(schema.roomTypes).set({ imageFileIds: [...t.imageFileIds, f.id] }).where(eq(schema.roomTypes.id, tid));
    return { fileId: f.id };
  }

  @Post('businesses/:id/rooms')
  async addRooms(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    await assertHotel(u, id, 'rooms.manage');
    const d = parse(z.object({ roomTypeId: z.string().uuid(), numbers: z.array(z.string().trim().min(1).max(10)).min(1).max(200) }), body);
    const [t] = await db.select().from(schema.roomTypes).where(and(eq(schema.roomTypes.id, d.roomTypeId), eq(schema.roomTypes.businessId, id)));
    if (!t) throw notFound('Room type');
    const rows = await db.insert(schema.rooms).values(d.numbers.map((number) => ({ businessId: id, roomTypeId: t.id, number }))).returning();
    await audit(u.id, 'rooms.added', 'room_type', t.id, { numbers: d.numbers });
    return rows;
  }

  @Patch('businesses/:id/rooms/:rid')
  async updateRoom(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('rid') rid: string, @Body() body: unknown) {
    await assertHotel(u, id, 'rooms.manage');
    const d = parse(z.object({ status: z.enum(['available', 'maintenance']).optional(), number: z.string().trim().min(1).max(10).optional() }), body);
    const [r] = await db.update(schema.rooms).set(d).where(and(eq(schema.rooms.id, rid), eq(schema.rooms.businessId, id))).returning();
    if (!r) throw notFound('Room');
    return r;
  }

  @Delete('businesses/:id/rooms/:rid')
  async deleteRoom(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('rid') rid: string) {
    await assertHotel(u, id, 'rooms.manage');
    const [used] = await db.select({ id: schema.reservations.id }).from(schema.reservations).where(eq(schema.reservations.roomId, rid)).limit(1);
    if (used) throw conflict('Rooms with reservation history cannot be deleted. Set them to maintenance instead.');
    await db.delete(schema.rooms).where(and(eq(schema.rooms.id, rid), eq(schema.rooms.businessId, id)));
    return { ok: true };
  }

  /** Availability calendar: booked vs total rooms per type per night. */
  @Get('businesses/:id/hotel/availability')
  async calendar(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query('from') from?: string, @Query('days') days = '14') {
    await assertHotel(u, id, 'reservations.manage').catch(() => assertHotel(u, id, 'rooms.manage'));
    const start = from ? parse(zDate, from) : new Date().toISOString().slice(0, 10);
    const n = Math.min(62, Math.max(1, Number(days) || 14));
    const r = await db.execute(sql`
      select rt.id as room_type_id, rt.name, d::date as night,
        (select count(*) from rooms r where r.room_type_id = rt.id and r.status = 'available')::int as total,
        (select count(*) from reservations x where x.room_type_id = rt.id and x.status in ('pending','confirmed','checked_in') and x.check_in <= d::date and x.check_out > d::date)::int as booked
      from room_types rt cross join generate_series(${start}::date, ${start}::date + ${n - 1}::int, interval '1 day') d
      where rt.business_id = ${id} order by rt.name, night`);
    return { from: start, days: n, cells: r.rows };
  }

  @Get('businesses/:id/reservations')
  async reservations(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query('status') status?: string) {
    await assertHotel(u, id, 'reservations.manage');
    return db.select({ r: schema.reservations, roomType: schema.roomTypes.name, room: schema.rooms.number, memberNumber: schema.memberProfiles.memberNumber, level: schema.memberships.level })
      .from(schema.reservations).innerJoin(schema.roomTypes, eq(schema.roomTypes.id, schema.reservations.roomTypeId)).innerJoin(schema.rooms, eq(schema.rooms.id, schema.reservations.roomId))
      .leftJoin(schema.memberProfiles, eq(schema.memberProfiles.userId, schema.reservations.userId)).leftJoin(schema.memberships, eq(schema.memberships.userId, schema.reservations.userId))
      .where(and(eq(schema.reservations.businessId, id), status ? eq(schema.reservations.status, status as any) : undefined)).orderBy(desc(schema.reservations.checkIn)).limit(300);
  }

  @Patch('businesses/:id/reservations/:rid')
  async updateReservation(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('rid') rid: string, @Body() body: unknown) {
    await assertHotel(u, id, 'reservations.manage');
    const d = parse(z.object({ status: z.enum(['confirmed', 'checked_in', 'checked_out', 'cancelled']), roomId: z.string().uuid().optional() }), body);
    const allowed: Record<string, string[]> = { pending: ['confirmed', 'cancelled'], confirmed: ['checked_in', 'cancelled'], checked_in: ['checked_out'] };
    const [r] = await db.select().from(schema.reservations).where(and(eq(schema.reservations.id, rid), eq(schema.reservations.businessId, id)));
    if (!r) throw notFound('Reservation');
    if (!allowed[r.status]?.includes(d.status)) throw bad(`Cannot move a reservation from ${r.status} to ${d.status}`);
    const set: any = { status: d.status, updatedAt: new Date() };
    if (d.roomId) set.roomId = d.roomId; // room move; exclusion constraint rejects conflicts
    await db.update(schema.reservations).set(set).where(eq(schema.reservations.id, rid));
    if (d.status === 'cancelled' && r.paymentIntentId) {
      const [i] = await db.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.id, r.paymentIntentId));
      if (['succeeded', 'partially_refunded'].includes(i.status)) await requestRefund(i, i.finalMinor - i.refundedMinor, 'Reservation cancelled by hotel', u, false);
      else await db.transaction((tx) => cancelIntent(tx, i.id, 'Reservation cancelled by hotel'));
    }
    await audit(u.id, 'reservation.status_changed', 'reservation', rid, { from: r.status, ...d });
    await notify(r.userId, { type: 'reservation_update', title: `Reservation ${d.status.replace('_', ' ')}`, body: `Booking ${r.bookingRef}`, link: `/member/reservations/${rid}` });
    return { ok: true };
  }

  @Get('businesses/:id/guests')
  async guests(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await assertHotel(u, id, 'reservations.manage');
    const r = await db.execute(sql`
      select r.user_id, max(r.guest_name) as guest_name, max(r.guest_phone) as guest_phone, mp.member_number, m.level, count(*)::int as stays,
        sum(r.nights) filter (where r.status in ('checked_out','checked_in','confirmed'))::int as nights, max(r.check_in) as last_stay,
        bool_or(r.status = 'checked_in') as in_house
      from reservations r left join member_profiles mp on mp.user_id = r.user_id left join memberships m on m.user_id = r.user_id
      where r.business_id = ${id} group by r.user_id, mp.member_number, m.level order by last_stay desc`);
    return r.rows;
  }

  @Get('businesses/:id/hotel/analytics')
  async analytics(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await assertHotel(u, id, 'reports.view');
    const occ = await db.execute(sql`
      select d::date as night,
        (select count(*) from reservations x where x.business_id = ${id} and x.status in ('confirmed','checked_in','checked_out') and x.check_in <= d::date and x.check_out > d::date)::int as occupied,
        (select count(*) from rooms r where r.business_id = ${id} and r.status = 'available')::int as total
      from generate_series(current_date - 29, current_date, interval '1 day') d order by night`);
    const totals = await db.execute(sql`
      select count(*) filter (where status <> 'cancelled')::int as bookings, count(*) filter (where status = 'cancelled')::int as cancelled,
        coalesce(sum(total_minor) filter (where status in ('confirmed','checked_in','checked_out')), 0)::bigint as revenue_minor,
        coalesce(avg(nights) filter (where status <> 'cancelled'), 0)::float as avg_nights
      from reservations where business_id = ${id} and created_at > now() - interval '30 days'`);
    const byType = await db.execute(sql`select rt.name, count(r.id)::int as bookings, coalesce(sum(r.total_minor),0)::bigint as revenue_minor from room_types rt left join reservations r on r.room_type_id = rt.id and r.status <> 'cancelled' where rt.business_id = ${id} group by rt.id order by revenue_minor desc`);
    return { occupancy: occ.rows, totals: totals.rows[0], byType: byType.rows };
  }

  /* ───── Public & member ───── */
  @Public() @Get('hotels/:id/rooms')
  async publicRooms(@Param('id') id: string, @Query() q: unknown, @CurrentUser() u?: AuthUser) {
    const d = parse(z.object({ checkIn: zDate.optional(), checkOut: zDate.optional(), guests: z.coerce.number().int().min(1).max(20).default(1) }), q);
    const [b] = await db.select().from(schema.businesses).where(and(eq(schema.businesses.id, id), eq(schema.businesses.kind, 'hotel'), eq(schema.businesses.status, 'approved')));
    if (!b) throw notFound('Hotel');
    const types = await db.select().from(schema.roomTypes).where(and(eq(schema.roomTypes.businessId, id), eq(schema.roomTypes.status, 'active'))).orderBy(asc(schema.roomTypes.priceMinor));
    const level = u ? (await activeMembership(u.id))?.level ?? null : null;
    const rules = await loadDiscountRules();
    const nights = d.checkIn && d.checkOut ? nightsBetween(d.checkIn, d.checkOut) : null;
    return {
      hotel: { id: b.id, name: b.name, address: b.address, currency: b.currency, checkInTime: b.checkInTime, checkOutTime: b.checkOutTime, houseRules: b.houseRules, facilities: b.facilities, vipPrivileges: b.vipPrivileges },
      nights, memberLevel: level,
      roomTypes: await Promise.all(types.map(async (t) => {
        const free = d.checkIn && d.checkOut ? (await freeRooms(db, t.id, d.checkIn, d.checkOut)).length : null;
        return { ...t, fitsGuests: t.capacity >= d.guests, availableRooms: free, pricing: await displayPrice(db, level, b, null, t.priceMinor, rules), stayTotalMinor: nights ? t.priceMinor * nights : null };
      })),
    };
  }

  @Post('reservations')
  async reserve(@CurrentUser() u: AuthUser, @Body() body: unknown, @Req() req: Request) {
    const d = parse(z.object({
      roomTypeId: z.string().uuid(), checkIn: zDate, checkOut: zDate, guests: z.coerce.number().int().min(1).max(20),
      guestName: z.string().trim().min(2).max(120), guestPhone: z.string().trim().max(20).optional(), specialRequests: z.string().trim().max(500).optional(), payNow: z.boolean().default(true),
    }), body);
    const m = await requireActiveMember(u.id);
    const nights = nightsBetween(d.checkIn, d.checkOut);
    if (d.checkIn < new Date().toISOString().slice(0, 10)) throw bad('Check-in cannot be in the past');
    if (nights > 30) throw bad('Reservations are limited to 30 nights');
    const result = await db.transaction(async (tx) => {
      const [t] = await tx.select().from(schema.roomTypes).where(eq(schema.roomTypes.id, d.roomTypeId)).for('update'); // serialises bookings per room type
      if (!t || t.status !== 'active') throw notFound('Room type');
      if (t.capacity < d.guests) throw bad(`This room holds up to ${t.capacity} guests`);
      const [b] = await tx.select().from(schema.businesses).where(eq(schema.businesses.id, t.businessId));
      if (b.status !== 'approved') throw bad('This hotel is not accepting reservations');
      const free = await freeRooms(tx, t.id, d.checkIn, d.checkOut);
      if (!free.length) throw conflict('No rooms of this type are available for those dates');
      const price = t.priceMinor * nights;
      const q = await quote(tx, u.id, b, [{ amountMinor: price }]);
      const [r] = await tx.insert(schema.reservations).values({
        bookingRef: `HTL-${randomCode(8)}`, userId: u.id, businessId: b.id, roomTypeId: t.id, roomId: free[0].id, checkIn: d.checkIn, checkOut: d.checkOut, nights, guests: d.guests,
        priceMinor: price, discountMinor: q.discountMinor, totalMinor: q.finalMinor, currency: b.currency, vipPrivileges: m.level === 'vip' ? b.vipPrivileges : null,
        guestName: d.guestName, guestPhone: d.guestPhone, specialRequests: d.specialRequests,
      }).returning();
      let reference: string | null = null;
      if (d.payNow) {
        const intent = await createIntent(tx, { kind: 'hotel', source: 'online', status: 'awaiting_member', payerUserId: u.id, business: b, currency: b.currency, originalMinor: price, discountMinor: q.discountMinor, discountBps: q.bps, ruleIds: q.ruleIds, level: q.level, description: `${t.name}, ${nights} night(s) at ${b.name}`, links: { reservationId: r.id }, ttlMinutes: 30 });
        await tx.update(schema.reservations).set({ paymentIntentId: intent.id }).where(eq(schema.reservations.id, r.id));
        reference = intent.reference;
      }
      return { reservation: r, paymentReference: reference, hotel: b };
    });
    await audit(u.id, 'reservation.created', 'reservation', result.reservation.id, { nights, payNow: d.payNow }, ipOf(req));
    if (!d.payNow) {
      await notifyBusiness(result.hotel.id, 'reservations.manage', { type: 'new_booking', title: 'New reservation (pay at hotel)', body: `${result.reservation.bookingRef}: ${d.checkIn} → ${d.checkOut}. Please confirm.`, link: `/business/${result.hotel.id}/reservations` });
      await notify(u.id, { type: 'hotel_booking_received', title: 'Reservation received', body: `${result.reservation.bookingRef} is awaiting confirmation from ${result.hotel.name}.`, link: `/member/reservations/${result.reservation.id}` });
    }
    return { reservation: result.reservation, paymentReference: result.paymentReference };
  }

  @Get('reservations')
  async mine(@CurrentUser() u: AuthUser) {
    return db.select({ r: schema.reservations, hotel: schema.businesses.name, roomType: schema.roomTypes.name, room: schema.rooms.number, reference: schema.paymentIntents.reference, paymentStatus: schema.paymentIntents.status })
      .from(schema.reservations).innerJoin(schema.businesses, eq(schema.businesses.id, schema.reservations.businessId)).innerJoin(schema.roomTypes, eq(schema.roomTypes.id, schema.reservations.roomTypeId))
      .innerJoin(schema.rooms, eq(schema.rooms.id, schema.reservations.roomId)).leftJoin(schema.paymentIntents, eq(schema.paymentIntents.id, schema.reservations.paymentIntentId))
      .where(eq(schema.reservations.userId, u.id)).orderBy(desc(schema.reservations.checkIn));
  }

  @Get('reservations/:id')
  async one(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const r = (await this.mine(u)).find((x) => x.r.id === id);
    if (!r) throw notFound('Reservation');
    const [b] = await db.select().from(schema.businesses).where(eq(schema.businesses.id, r.r.businessId));
    return { ...r, hotelAddress: b.address, checkInTime: b.checkInTime, checkOutTime: b.checkOutTime, houseRules: b.houseRules };
  }

  /** Free cancellation before the check-in date; paid bookings are refunded automatically. */
  @Post('reservations/:id/cancel')
  async cancel(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const [r] = await db.select().from(schema.reservations).where(and(eq(schema.reservations.id, id), eq(schema.reservations.userId, u.id)));
    if (!r) throw notFound('Reservation');
    if (!['pending', 'confirmed'].includes(r.status)) throw bad(`Cannot cancel a reservation that is ${r.status.replace('_', ' ')}`);
    if (r.checkIn <= new Date().toISOString().slice(0, 10)) throw bad('Reservations can be cancelled online until the day before check-in. Please contact the hotel.');
    await db.update(schema.reservations).set({ status: 'cancelled', updatedAt: new Date() }).where(eq(schema.reservations.id, id));
    let refunded = false;
    if (r.paymentIntentId) {
      const [i] = await db.select().from(schema.paymentIntents).where(eq(schema.paymentIntents.id, r.paymentIntentId));
      if (['succeeded', 'partially_refunded'].includes(i.status)) { await requestRefund(i, i.finalMinor - i.refundedMinor, 'Reservation cancelled by guest', u, true); refunded = true; }
      else await db.transaction((tx) => cancelIntent(tx, i.id, 'Reservation cancelled'));
    }
    await notifyBusiness(r.businessId, 'reservations.manage', { type: 'reservation_cancelled', title: 'Reservation cancelled', body: `${r.bookingRef} was cancelled by the guest.` });
    await audit(u.id, 'reservation.cancelled', 'reservation', id, { refunded });
    return { ok: true, refunded };
  }
}
