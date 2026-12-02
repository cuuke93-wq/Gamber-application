/** Phase 6: hospitals & clinics – departments, doctors, schedules, appointments, queue, live display. */
import { Body, Controller, Get, MessageEvent, Param, Patch, Post, Put, Query, Req, Sse, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { EventEmitter } from 'node:events';
import { Observable, interval, map, merge, startWith, switchMap, from, filter } from 'rxjs';
import { and, asc, count, desc, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import QRCode from 'qrcode';
import { db, schema, type Tx } from '../db/db';
import { CurrentUser, Public, type AuthUser } from '../common/auth';
import { bad, conflict, forbidden, ipOf, notFound, parse, zDate, zMoneyMajor, zTime } from '../common/http';
import { sign, verifySignature } from '../common/crypto';
import { audit, nextSequence } from '../core/core';
import { storeFile, type UploadedFile as UF } from '../core/files';
import { notify, notifyBusiness } from '../core/notify';
import { queueCode, scheduleSlots } from '../domain/rules';
import { activeMembership, assertBusinessAccess, requireActiveMember } from './access';
import { displayPrice, loadDiscountRules, quote } from './pricing';

const upload = FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } });
const queueBus = new EventEmitter();
queueBus.setMaxListeners(1000);
const emitQueue = (businessId: string) => queueBus.emit('change', businessId);

export function ticketPayload(bookingRef: string) { return `GAMBER:H:${bookingRef}:${sign(`H|${bookingRef}`)}`; }

const localDate = (d = new Date()) => d.toISOString().slice(0, 10);
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

async function assertHospital(u: AuthUser, businessId: string, perm: string) {
  const access = await assertBusinessAccess(u, businessId, perm);
  if (access.business.kind !== 'hospital') throw bad('This business is not a hospital or clinic');
  return access;
}

/** Atomic per-doctor, per-day queue number (row-level upsert, no gaps or duplicates under concurrency). */
async function issueTicket(tx: Tx, doctor: typeof schema.doctors.$inferSelect, date: string, extra: { appointmentId?: string; userId?: string; walkInName?: string }) {
  const r = await tx.execute<{ last_number: number }>(sql`
    insert into queue_counters (doctor_id, session_date, last_number) values (${doctor.id}, ${date}, 1)
    on conflict (doctor_id, session_date) do update set last_number = queue_counters.last_number + 1
    returning last_number`);
  const n = Number(r.rows[0].last_number);
  const [t] = await tx.insert(schema.queueTickets).values({
    businessId: doctor.businessId, doctorId: doctor.id, sessionDate: date, number: n, code: queueCode(doctor.queuePrefix, n),
    appointmentId: extra.appointmentId ?? null, userId: extra.userId ?? null, walkInName: extra.walkInName ?? null,
  }).returning();
  await tx.insert(schema.queueEvents).values({ ticketId: t.id, event: 'issued' });
  return t;
}

async function slotsFor(doctorId: string, date: string) {
  const sched = await db.select().from(schema.doctorSchedules).where(and(eq(schema.doctorSchedules.doctorId, doctorId), eq(schema.doctorSchedules.weekday, weekday(date))));
  const all = sched.flatMap((s) => scheduleSlots(s.startTime, s.endTime, s.slotMinutes)).sort();
  const booked = await db.select({ slot: schema.appointments.slotTime }).from(schema.appointments)
    .where(and(eq(schema.appointments.doctorId, doctorId), eq(schema.appointments.appointmentDate, date), ne(schema.appointments.status, 'cancelled')));
  const taken = new Set(booked.map((b) => b.slot));
  const now = new Date();
  const isToday = date === localDate(now);
  const nowHm = `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}`;
  return all.map((slot) => ({ slot, available: !taken.has(slot) && (!isToday || slot > nowHm) }));
}

async function queueSnapshot(businessId: string, date = localDate()) {
  const doctors = await db.select({ d: schema.doctors, dept: schema.departments.name }).from(schema.doctors)
    .innerJoin(schema.departments, eq(schema.departments.id, schema.doctors.departmentId)).where(eq(schema.doctors.businessId, businessId)).orderBy(asc(schema.doctors.queuePrefix));
  const tickets = await db.select().from(schema.queueTickets).where(and(eq(schema.queueTickets.businessId, businessId), eq(schema.queueTickets.sessionDate, date))).orderBy(asc(schema.queueTickets.number));
  return doctors.map(({ d, dept }) => {
    const mine = tickets.filter((t) => t.doctorId === d.id);
    const current = [...mine].filter((t) => ['called', 'in_consultation'].includes(t.status)).sort((a, b) => +(b.calledAt ?? 0) - +(a.calledAt ?? 0))[0];
    const waiting = mine.filter((t) => ['arrived', 'waiting'].includes(t.status)).sort((a, b) => (a.status === b.status ? a.number - b.number : a.status === 'arrived' ? -1 : 1));
    return { doctorId: d.id, doctor: d.fullName, department: dept, status: d.status, current: current?.code ?? null, currentStatus: current?.status ?? null, next: waiting[0]?.code ?? null, waiting: waiting.length, completed: mine.filter((t) => t.status === 'completed').length };
  });
}

function sse(businessId: string, build: () => Promise<unknown>): Observable<MessageEvent> {
  const changes = new Observable<string>((sub) => {
    const h = (id: string) => sub.next(id);
    queueBus.on('change', h);
    return () => queueBus.off('change', h);
  }).pipe(filter((id) => id === businessId));
  return merge(changes, interval(15_000)).pipe(startWith(0), switchMap(() => from(build())), map((data) => ({ data }) as MessageEvent));
}

const DoctorSchema = z.object({
  departmentId: z.string().uuid(), fullName: z.string().trim().min(3).max(120), specialty: z.string().trim().min(2).max(100),
  qualifications: z.string().trim().max(300).optional(), experienceYears: z.coerce.number().int().min(0).max(70).default(0),
  consultationFee: zMoneyMajor, status: z.enum(['available', 'unavailable', 'on_leave']).default('available'), bio: z.string().trim().max(2000).optional(),
});

@Controller()
export class HospitalsController {
  /* ───── Management: departments ───── */
  @Get('businesses/:id/departments')
  async departments(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await assertHospital(u, id, 'queue.manage').catch(() => assertHospital(u, id, 'doctors.manage'));
    return db.select().from(schema.departments).where(eq(schema.departments.businessId, id)).orderBy(asc(schema.departments.name));
  }

  @Post('businesses/:id/departments')
  async addDepartment(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    await assertHospital(u, id, 'doctors.manage');
    const d = parse(z.object({ name: z.string().trim().min(2).max(80), description: z.string().trim().max(500).optional() }), body);
    const [r] = await db.insert(schema.departments).values({ businessId: id, ...d }).returning();
    await audit(u.id, 'department.created', 'department', r.id, d);
    return r;
  }

  @Patch('businesses/:id/departments/:did')
  async updateDepartment(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('did') did: string, @Body() body: unknown) {
    await assertHospital(u, id, 'doctors.manage');
    const d = parse(z.object({ name: z.string().trim().min(2).max(80).optional(), description: z.string().trim().max(500).optional(), active: z.boolean().optional() }), body);
    const [r] = await db.update(schema.departments).set(d).where(and(eq(schema.departments.id, did), eq(schema.departments.businessId, id))).returning();
    return r;
  }

  /* ───── Management: doctors & schedules ───── */
  @Get('businesses/:id/doctors')
  async doctors(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await assertHospital(u, id, 'queue.manage').catch(() => assertHospital(u, id, 'doctors.manage'));
    const docs = await db.select().from(schema.doctors).where(eq(schema.doctors.businessId, id)).orderBy(asc(schema.doctors.queuePrefix));
    const sched = docs.length ? await db.select().from(schema.doctorSchedules).where(inArray(schema.doctorSchedules.doctorId, docs.map((d) => d.id))) : [];
    return docs.map((d) => ({ ...d, schedules: sched.filter((s) => s.doctorId === d.id) }));
  }

  @Post('businesses/:id/doctors')
  async addDoctor(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const { business } = await assertHospital(u, id, 'doctors.manage');
    const d = parse(DoctorSchema, body);
    const [dept] = await db.select().from(schema.departments).where(and(eq(schema.departments.id, d.departmentId), eq(schema.departments.businessId, id)));
    if (!dept) throw bad('Unknown department');
    const used = new Set((await db.select({ p: schema.doctors.queuePrefix }).from(schema.doctors).where(eq(schema.doctors.businessId, id))).map((r) => r.p));
    const prefix = 'ABCDEFGHJKLMNPQRSTUVWXYZ'.split('').find((l) => !used.has(l)) ?? `Z${used.size}`;
    const { consultationFee, ...rest } = d;
    const [doc] = await db.insert(schema.doctors).values({ ...rest, businessId: id, consultationFeeMinor: consultationFee, currency: business.currency, queuePrefix: prefix }).returning();
    await audit(u.id, 'doctor.created', 'doctor', doc.id, { businessId: id, name: doc.fullName });
    return doc;
  }

  @Patch('businesses/:id/doctors/:did')
  async updateDoctor(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('did') did: string, @Body() body: unknown) {
    await assertHospital(u, id, 'doctors.manage');
    const { consultationFee, ...rest } = parse(DoctorSchema.partial(), body);
    const [doc] = await db.update(schema.doctors).set({ ...rest, ...(consultationFee !== undefined ? { consultationFeeMinor: consultationFee } : {}) }).where(and(eq(schema.doctors.id, did), eq(schema.doctors.businessId, id))).returning();
    if (!doc) throw notFound('Doctor');
    emitQueue(id);
    return doc;
  }

  @Post('businesses/:id/doctors/:did/photo') @UseInterceptors(upload)
  async doctorPhoto(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('did') did: string, @UploadedFile() file: UF) {
    await assertHospital(u, id, 'doctors.manage');
    const f = await storeFile(file, { ownerUserId: u.id, visibility: 'public', purpose: 'doctor_photo' });
    await db.update(schema.doctors).set({ photoFileId: f.id }).where(and(eq(schema.doctors.id, did), eq(schema.doctors.businessId, id)));
    return { fileId: f.id };
  }

  @Put('businesses/:id/doctors/:did/schedules')
  async setSchedules(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('did') did: string, @Body() body: unknown) {
    await assertHospital(u, id, 'doctors.manage');
    const d = parse(z.object({ schedules: z.array(z.object({ weekday: z.number().int().min(0).max(6), startTime: zTime, endTime: zTime, slotMinutes: z.number().int().min(5).max(120) })).max(28) }), body);
    for (const s of d.schedules) if (s.endTime <= s.startTime) throw bad('Each session must end after it starts');
    const [doc] = await db.select().from(schema.doctors).where(and(eq(schema.doctors.id, did), eq(schema.doctors.businessId, id)));
    if (!doc) throw notFound('Doctor');
    await db.transaction(async (tx) => {
      await tx.delete(schema.doctorSchedules).where(eq(schema.doctorSchedules.doctorId, did));
      if (d.schedules.length) await tx.insert(schema.doctorSchedules).values(d.schedules.map((s) => ({ ...s, doctorId: did })));
    });
    await audit(u.id, 'doctor.schedule_updated', 'doctor', did, d);
    return { ok: true };
  }

  /* ───── Public directory ───── */
  @Public() @Get('hospitals/:id')
  async hospital(@Param('id') id: string, @CurrentUser() u?: AuthUser) {
    const [b] = await db.select().from(schema.businesses).where(and(eq(schema.businesses.id, id), eq(schema.businesses.status, 'approved'), eq(schema.businesses.kind, 'hospital')));
    if (!b) throw notFound('Hospital');
    const depts = await db.select().from(schema.departments).where(and(eq(schema.departments.businessId, id), eq(schema.departments.active, true)));
    const docs = await db.select().from(schema.doctors).where(eq(schema.doctors.businessId, id));
    const sched = docs.length ? await db.select().from(schema.doctorSchedules).where(inArray(schema.doctorSchedules.doctorId, docs.map((d) => d.id))) : [];
    const level = u ? (await activeMembership(u.id))?.level ?? null : null;
    const rules = await loadDiscountRules();
    const [city] = await db.select().from(schema.cities).where(eq(schema.cities.id, b.cityId));
    return {
      id: b.id, name: b.name, address: b.address, city: city.name, phone: b.phone, description: b.description, vipPrivileges: b.vipPrivileges, logoFileId: b.logoFileId, coverFileId: b.coverFileId, currency: b.currency, lat: b.lat, lng: b.lng,
      departments: depts,
      doctors: await Promise.all(docs.map(async (d) => ({
        id: d.id, fullName: d.fullName, specialty: d.specialty, departmentId: d.departmentId, qualifications: d.qualifications, experienceYears: d.experienceYears, photoFileId: d.photoFileId, status: d.status, bio: d.bio,
        currency: d.currency, fee: await displayPrice(db, level, b, null, d.consultationFeeMinor, rules), days: [...new Set(sched.filter((s) => s.doctorId === d.id).map((s) => s.weekday))].sort(),
        sessions: sched.filter((s) => s.doctorId === d.id).map((s) => ({ weekday: s.weekday, startTime: s.startTime, endTime: s.endTime })),
      }))),
    };
  }

  @Public() @Get('doctors/:id/availability')
  async availability(@Param('id') id: string, @Query('date') date: string) {
    const dt = parse(zDate, date);
    const [doc] = await db.select().from(schema.doctors).where(eq(schema.doctors.id, id));
    if (!doc) throw notFound('Doctor');
    if (doc.status !== 'available') return { date: dt, doctorStatus: doc.status, slots: [] };
    if (dt < localDate()) return { date: dt, slots: [] };
    return { date: dt, doctorStatus: doc.status, slots: await slotsFor(id, dt) };
  }

  /* ───── Member: appointments ───── */
  @Post('appointments')
  async book(@CurrentUser() u: AuthUser, @Body() body: unknown, @Req() req: Request) {
    const d = parse(z.object({ doctorId: z.string().uuid(), date: zDate, slotTime: zTime, notes: z.string().trim().max(500).optional() }), body);
    const m = await requireActiveMember(u.id);
    const [doc] = await db.select().from(schema.doctors).where(eq(schema.doctors.id, d.doctorId));
    if (!doc || doc.status !== 'available') throw bad('This doctor is not taking appointments');
    const [b] = await db.select().from(schema.businesses).where(eq(schema.businesses.id, doc.businessId));
    if (b.status !== 'approved') throw bad('This hospital is not accepting bookings');
    const maxDate = localDate(new Date(Date.now() + 60 * 86_400_000));
    if (d.date < localDate() || d.date > maxDate) throw bad('Appointments can be booked up to 60 days ahead');
    const slot = (await slotsFor(doc.id, d.date)).find((s) => s.slot === d.slotTime);
    if (!slot) throw bad('The doctor does not consult at that time');
    if (!slot.available) throw conflict('That time slot is no longer available');
    const dup = await db.select({ id: schema.appointments.id }).from(schema.appointments)
      .where(and(eq(schema.appointments.userId, u.id), eq(schema.appointments.doctorId, doc.id), eq(schema.appointments.appointmentDate, d.date), ne(schema.appointments.status, 'cancelled')));
    if (dup.length) throw conflict('You already have an appointment with this doctor on that day');
    const q = await quote(db, u.id, b, [{ amountMinor: doc.consultationFeeMinor }]);
    const appt = await db.transaction(async (tx) => {
      const seq = await nextSequence('appointment', tx);
      const [a] = await tx.insert(schema.appointments).values({
        bookingRef: `HSP-${String(seq).padStart(6, '0')}`, userId: u.id, businessId: b.id, doctorId: doc.id, departmentId: doc.departmentId,
        appointmentDate: d.date, slotTime: d.slotTime, feeMinor: doc.consultationFeeMinor, discountMinor: q.discountMinor, currency: doc.currency, notes: d.notes,
      }).returning(); // partial unique index guarantees no double booking under concurrency
      const t = await issueTicket(tx, doc, d.date, { appointmentId: a.id, userId: u.id });
      await tx.update(schema.appointments).set({ queueTicketId: t.id }).where(eq(schema.appointments.id, a.id));
      return { ...a, queueTicketId: t.id };
    });
    await audit(u.id, 'appointment.booked', 'appointment', appt.id, { doctorId: doc.id, date: d.date, slot: d.slotTime }, ipOf(req));
    await notify(u.id, { type: 'appointment_confirmation', title: 'Appointment confirmed', body: `${doc.fullName} at ${b.name} on ${d.date} at ${d.slotTime}. Ref ${appt.bookingRef}.${m.level === 'vip' && b.vipPrivileges ? ' VIP privileges apply.' : ''}`, link: `/member/appointments/${appt.id}`, channels: ['sms'] });
    await notifyBusiness(b.id, 'queue.manage', { type: 'new_appointment', title: 'New appointment', body: `${doc.fullName} – ${d.date} ${d.slotTime} (${appt.bookingRef})` });
    emitQueue(b.id);
    return this.ticket(u, appt.id);
  }

  @Get('appointments')
  async mine(@CurrentUser() u: AuthUser) {
    return db.select({ a: schema.appointments, doctor: schema.doctors.fullName, specialty: schema.doctors.specialty, hospital: schema.businesses.name, queueCode: schema.queueTickets.code, queueStatus: schema.queueTickets.status })
      .from(schema.appointments).innerJoin(schema.doctors, eq(schema.doctors.id, schema.appointments.doctorId)).innerJoin(schema.businesses, eq(schema.businesses.id, schema.appointments.businessId))
      .leftJoin(schema.queueTickets, eq(schema.queueTickets.id, schema.appointments.queueTicketId)).where(eq(schema.appointments.userId, u.id)).orderBy(desc(schema.appointments.appointmentDate));
  }

  @Get('appointments/:id')
  async ticket(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const [r] = await db.select({ a: schema.appointments, d: schema.doctors, b: schema.businesses, t: schema.queueTickets, dept: schema.departments.name, member: schema.users.fullName, memberNumber: schema.memberProfiles.memberNumber })
      .from(schema.appointments).innerJoin(schema.doctors, eq(schema.doctors.id, schema.appointments.doctorId)).innerJoin(schema.businesses, eq(schema.businesses.id, schema.appointments.businessId))
      .innerJoin(schema.departments, eq(schema.departments.id, schema.appointments.departmentId)).innerJoin(schema.users, eq(schema.users.id, schema.appointments.userId))
      .leftJoin(schema.memberProfiles, eq(schema.memberProfiles.userId, schema.appointments.userId)).leftJoin(schema.queueTickets, eq(schema.queueTickets.id, schema.appointments.queueTicketId))
      .where(eq(schema.appointments.id, id));
    if (!r) throw notFound('Appointment');
    if (r.a.userId !== u.id) await assertHospital(u, r.a.businessId, 'queue.manage');
    const payload = ticketPayload(r.a.bookingRef);
    const level = (await activeMembership(r.a.userId))?.level;
    const snap = (await queueSnapshot(r.b.id, r.a.appointmentDate)).find((s) => s.doctorId === r.d.id);
    return {
      id: r.a.id, doctorId: r.d.id, bookingRef: r.a.bookingRef, status: r.a.status, member: r.member, memberNumber: r.memberNumber, hospital: r.b.name, hospitalAddress: r.b.address,
      doctor: r.d.fullName, specialty: r.d.specialty, department: r.dept, date: r.a.appointmentDate, time: r.a.slotTime,
      queueNumber: r.t?.code ?? null, queueStatus: r.t?.status ?? null, nowServing: snap?.current ?? null, waitingAhead: r.t ? snap?.waiting : null,
      feeMinor: r.a.feeMinor, discountMinor: r.a.discountMinor, currency: r.a.currency, vipPrivileges: level === 'vip' ? r.b.vipPrivileges : null,
      qr: { payload, svg: await QRCode.toString(payload, { type: 'svg', margin: 1, color: { dark: '#1F1A16', light: '#FFFFFF' } }) },
    };
  }

  @Post('appointments/:id/cancel')
  async cancel(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const [a] = await db.select().from(schema.appointments).where(eq(schema.appointments.id, id));
    if (!a) throw notFound('Appointment');
    if (a.userId !== u.id) await assertHospital(u, a.businessId, 'queue.manage');
    if (!['confirmed'].includes(a.status)) throw bad(`Cannot cancel an appointment that is ${a.status}`);
    await db.transaction(async (tx) => {
      await tx.update(schema.appointments).set({ status: 'cancelled', updatedAt: new Date() }).where(eq(schema.appointments.id, id));
      if (a.queueTicketId) await tx.update(schema.queueTickets).set({ status: 'cancelled' }).where(eq(schema.queueTickets.id, a.queueTicketId));
    });
    await audit(u.id, 'appointment.cancelled', 'appointment', id);
    if (a.userId !== u.id) await notify(a.userId, { type: 'appointment_cancelled', title: 'Appointment cancelled', body: `Your appointment ${a.bookingRef} was cancelled by the hospital.`, channels: ['sms'] });
    emitQueue(a.businessId);
    return { ok: true };
  }

  @Post('appointments/:id/reschedule')
  async reschedule(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const d = parse(z.object({ date: zDate, slotTime: zTime }), body);
    const [a] = await db.select().from(schema.appointments).where(eq(schema.appointments.id, id));
    if (!a) throw notFound('Appointment');
    if (a.userId !== u.id) await assertHospital(u, a.businessId, 'queue.manage');
    if (a.status !== 'confirmed') throw bad('Only confirmed appointments can be rescheduled');
    const slot = (await slotsFor(a.doctorId, d.date)).find((s) => s.slot === d.slotTime);
    if (!slot?.available || d.date < localDate()) throw conflict('That time slot is not available');
    const [doc] = await db.select().from(schema.doctors).where(eq(schema.doctors.id, a.doctorId));
    await db.transaction(async (tx) => {
      if (a.queueTicketId) await tx.update(schema.queueTickets).set({ status: 'cancelled' }).where(eq(schema.queueTickets.id, a.queueTicketId));
      await tx.update(schema.appointments).set({ appointmentDate: d.date, slotTime: d.slotTime, updatedAt: new Date() }).where(eq(schema.appointments.id, id));
      const t = await issueTicket(tx, doc, d.date, { appointmentId: id, userId: a.userId });
      await tx.update(schema.appointments).set({ queueTicketId: t.id }).where(eq(schema.appointments.id, id));
    });
    await audit(u.id, 'appointment.rescheduled', 'appointment', id, d);
    await notify(a.userId, { type: 'appointment_rescheduled', title: 'Appointment rescheduled', body: `${a.bookingRef} is now on ${d.date} at ${d.slotTime}.`, link: `/member/appointments/${id}`, channels: ['sms'] });
    emitQueue(a.businessId);
    return this.ticket(u, id);
  }

  /* ───── Reception & queue ───── */
  @Get('businesses/:id/queue')
  async queue(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query('date') date?: string) {
    const { business } = await assertHospital(u, id, 'queue.manage');
    const day = date ? parse(zDate, date) : localDate();
    const tickets = await db.select({ t: schema.queueTickets, a: schema.appointments, patient: schema.users.fullName, memberNumber: schema.memberProfiles.memberNumber })
      .from(schema.queueTickets).leftJoin(schema.appointments, eq(schema.appointments.id, schema.queueTickets.appointmentId))
      .leftJoin(schema.users, eq(schema.users.id, schema.queueTickets.userId)).leftJoin(schema.memberProfiles, eq(schema.memberProfiles.userId, schema.queueTickets.userId))
      .where(and(eq(schema.queueTickets.businessId, id), eq(schema.queueTickets.sessionDate, day))).orderBy(asc(schema.queueTickets.number));
    const vipIds = new Set((await db.select({ id: schema.memberships.userId }).from(schema.memberships).where(eq(schema.memberships.level, 'vip'))).map((r) => r.id));
    return {
      date: day, displayToken: business.displayToken, summary: await queueSnapshot(id, day),
      tickets: tickets.map(({ t, a, patient, memberNumber }) => ({
        id: t.id, code: t.code, number: t.number, doctorId: t.doctorId, status: t.status, patient: patient ?? t.walkInName, memberNumber, vip: !!t.userId && vipIds.has(t.userId),
        walkIn: !t.appointmentId, appointmentId: a?.id ?? null, bookingRef: a?.bookingRef ?? null, slotTime: a?.slotTime ?? null, calledAt: t.calledAt,
      })),
    };
  }

  @Post('businesses/:id/queue/walk-in')
  async walkIn(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    await assertHospital(u, id, 'queue.manage');
    const d = parse(z.object({ doctorId: z.string().uuid(), name: z.string().trim().min(2).max(120) }), body);
    const [doc] = await db.select().from(schema.doctors).where(and(eq(schema.doctors.id, d.doctorId), eq(schema.doctors.businessId, id)));
    if (!doc) throw notFound('Doctor');
    const t = await db.transaction(async (tx) => {
      const t = await issueTicket(tx, doc, localDate(), { walkInName: d.name });
      await tx.update(schema.queueTickets).set({ status: 'arrived' }).where(eq(schema.queueTickets.id, t.id));
      return { ...t, status: 'arrived' };
    });
    await audit(u.id, 'queue.walk_in', 'queue_ticket', t.id, { doctorId: doc.id });
    emitQueue(id);
    return t;
  }

  @Post('businesses/:id/queue/check-in')
  async checkIn(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    await assertHospital(u, id, 'queue.manage');
    const d = parse(z.object({ payload: z.string().optional(), bookingRef: z.string().optional() }), body);
    let ref = d.bookingRef?.trim().toUpperCase();
    if (d.payload) {
      const m = /^GAMBER:H:(HSP-\d+):([A-Za-z0-9_-]+)$/.exec(d.payload.trim());
      if (!m || !verifySignature(`H|${m[1]}`, m[2])) throw bad('Invalid appointment ticket');
      ref = m[1];
    }
    const [a] = await db.select().from(schema.appointments).where(and(eq(schema.appointments.bookingRef, ref ?? ''), eq(schema.appointments.businessId, id)));
    if (!a) throw notFound('Appointment');
    if (a.appointmentDate !== localDate()) throw bad(`This appointment is for ${a.appointmentDate}`);
    return this.action(u, id, a.queueTicketId!, { action: 'arrive' });
  }

  @Post('businesses/:id/queue/tickets/:tid/action')
  async action(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('tid') tid: string, @Body() body: unknown) {
    await assertHospital(u, id, 'queue.manage');
    const d = parse(z.object({ action: z.enum(['arrive', 'call', 'recall', 'start', 'complete', 'no_show', 'cancel']) }), body);
    const transitions: Record<string, { from: string[]; to: string; appt?: string }> = {
      arrive: { from: ['waiting'], to: 'arrived', appt: 'arrived' },
      call: { from: ['waiting', 'arrived'], to: 'called' },
      recall: { from: ['called', 'no_show'], to: 'called' },
      start: { from: ['called', 'arrived'], to: 'in_consultation', appt: 'in_consultation' },
      complete: { from: ['in_consultation', 'called'], to: 'completed', appt: 'completed' },
      no_show: { from: ['waiting', 'arrived', 'called'], to: 'no_show', appt: 'no_show' },
      cancel: { from: ['waiting', 'arrived', 'called'], to: 'cancelled', appt: 'cancelled' },
    };
    const tr = transitions[d.action];
    const t = await db.transaction(async (tx) => {
      const [t] = await tx.select().from(schema.queueTickets).where(and(eq(schema.queueTickets.id, tid), eq(schema.queueTickets.businessId, id))).for('update');
      if (!t) throw notFound('Ticket');
      if (!tr.from.includes(t.status)) throw bad(`Cannot ${d.action.replace('_', ' ')} a ticket that is ${t.status.replace('_', ' ')}`);
      const set: any = { status: tr.to };
      if (['call', 'recall'].includes(d.action)) set.calledAt = new Date();
      if (d.action === 'complete') set.completedAt = new Date();
      const [upd] = await tx.update(schema.queueTickets).set(set).where(eq(schema.queueTickets.id, tid)).returning();
      if (tr.appt && t.appointmentId) await tx.update(schema.appointments).set({ status: tr.appt as any, updatedAt: new Date() }).where(eq(schema.appointments.id, t.appointmentId));
      await tx.insert(schema.queueEvents).values({ ticketId: tid, event: d.action, actorId: u.id });
      return upd;
    });
    if (['call', 'recall'].includes(d.action) && t.userId) await notify(t.userId, { type: 'queue_called', title: `Ticket ${t.code} is being called`, body: 'Please proceed to the consultation room.', channels: ['sms'] });
    emitQueue(id);
    return t;
  }

  @Post('businesses/:id/queue/doctors/:did/call-next')
  async callNext(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('did') did: string) {
    await assertHospital(u, id, 'queue.manage');
    // Completes the patient currently in consultation, then calls the next arrived patient (falling back to waiting).
    const day = localDate();
    const current = await db.select().from(schema.queueTickets).where(and(eq(schema.queueTickets.doctorId, did), eq(schema.queueTickets.sessionDate, day), inArray(schema.queueTickets.status, ['in_consultation'])));
    for (const c of current) await this.action(u, id, c.id, { action: 'complete' });
    const candidates = await db.select().from(schema.queueTickets).where(and(eq(schema.queueTickets.doctorId, did), eq(schema.queueTickets.sessionDate, day), inArray(schema.queueTickets.status, ['arrived', 'waiting']))).orderBy(asc(schema.queueTickets.number));
    const next = candidates.find((c) => c.status === 'arrived') ?? candidates[0];
    if (!next) throw bad('No patients waiting for this doctor');
    return this.action(u, id, next.id, { action: 'call' });
  }

  @Get('businesses/:id/hospital/reports')
  async reports(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query('from') from?: string, @Query('to') to?: string) {
    await assertHospital(u, id, 'reports.view');
    const f = from ?? localDate(new Date(Date.now() - 30 * 86_400_000));
    const t = to ?? localDate();
    const byStatus = await db.select({ status: schema.appointments.status, n: count() }).from(schema.appointments)
      .where(and(eq(schema.appointments.businessId, id), gte(schema.appointments.appointmentDate, f), lte(schema.appointments.appointmentDate, t))).groupBy(schema.appointments.status);
    const byDoctor = await db.execute(sql`
      select d.full_name as doctor, count(a.id)::int as appointments, count(*) filter (where a.status = 'completed')::int as completed, count(*) filter (where a.status = 'no_show')::int as no_shows,
        (select count(*) from queue_tickets q where q.doctor_id = d.id and q.appointment_id is null and q.session_date between ${f} and ${t})::int as walk_ins
      from doctors d left join appointments a on a.doctor_id = d.id and a.appointment_date between ${f} and ${t} where d.business_id = ${id} group by d.id order by d.queue_prefix`);
    const daily = await db.execute(sql`select appointment_date as date, count(*)::int as n from appointments where business_id = ${id} and appointment_date between ${f} and ${t} group by appointment_date order by appointment_date`);
    return { from: f, to: t, byStatus, byDoctor: byDoctor.rows, daily: daily.rows };
  }

  @Get('businesses/:id/queue/stream') @Sse()
  async staffStream(@CurrentUser() u: AuthUser, @Param('id') id: string): Promise<Observable<MessageEvent>> {
    // Authorise before the stream (and its 200 status) starts: only staff with queue access may subscribe.
    await assertHospital(u, id, 'queue.manage');
    return sse(id, () => queueSnapshot(id));
  }

  /* ───── Public live display (no patient data; tokenised URL) ───── */
  @Public() @Get('public/queue/:token')
  async display(@Param('token') token: string) {
    const [b] = await db.select().from(schema.businesses).where(eq(schema.businesses.displayToken, token));
    if (!b || b.kind !== 'hospital') throw notFound('Display');
    return { hospital: b.name, date: localDate(), rows: await queueSnapshot(b.id), updatedAt: new Date().toISOString() };
  }

  @Public() @Get('public/queue/:token/stream') @Sse()
  displayStream(@Param('token') token: string): Observable<MessageEvent> {
    return from(db.select().from(schema.businesses).where(eq(schema.businesses.displayToken, token))).pipe(
      switchMap(([b]) => {
        if (!b || b.kind !== 'hospital') throw forbidden('Unknown display');
        return sse(b.id, async () => ({ hospital: b.name, date: localDate(), rows: await queueSnapshot(b.id), updatedAt: new Date().toISOString() }));
      }),
    );
  }
}

/** Appointment reminders for tomorrow (idempotent: one per appointment). */
export async function appointmentReminders() {
  const tomorrow = localDate(new Date(Date.now() + 86_400_000));
  const rows = await db.select({ a: schema.appointments, doctor: schema.doctors.fullName, hospital: schema.businesses.name }).from(schema.appointments)
    .innerJoin(schema.doctors, eq(schema.doctors.id, schema.appointments.doctorId)).innerJoin(schema.businesses, eq(schema.businesses.id, schema.appointments.businessId))
    .where(and(eq(schema.appointments.appointmentDate, tomorrow), eq(schema.appointments.status, 'confirmed')));
  let sent = 0;
  for (const r of rows) {
    const exists = await db.execute(sql`select 1 from notifications where user_id = ${r.a.userId} and type = 'appointment_reminder' and data->>'appointmentId' = ${r.a.id} limit 1`);
    if (exists.rows.length) continue;
    await notify(r.a.userId, { type: 'appointment_reminder', title: 'Appointment tomorrow', body: `${r.doctor} at ${r.hospital}, ${r.a.slotTime}. Ref ${r.a.bookingRef}.`, link: `/member/appointments/${r.a.id}`, data: { appointmentId: r.a.id }, channels: ['sms'] });
    sent++;
  }
  return { sent };
}
