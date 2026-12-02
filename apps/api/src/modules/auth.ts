import { Body, Controller, Get, HttpCode, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { and, desc, eq, gt, isNull, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db/db';
import { AllowMfaPending, CurrentUser, Public, SESSION_COOKIE, type AuthUser } from '../common/auth';
import { bad, conflict, ipOf, parse, zPhone } from '../common/http';
import { base32Encode, decrypt, encrypt, hashSecret, randomDigits, randomToken, sha256, verifySecret, verifyTotp } from '../common/crypto';
import { demoFeatures, isProd } from '../config';
import { audit } from '../core/core';
import { sendDirect } from '../core/notify';
import { businessesForUser } from './access';
import crypto from 'node:crypto';

const SESSION_DAYS = 7;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

const zPassword = z.string().min(8, 'At least 8 characters').max(128)
  .regex(/[A-Za-z]/, 'Must contain a letter').regex(/[0-9]/, 'Must contain a number');

const RegisterSchema = z.object({
  fullName: z.string().trim().min(3).max(120),
  email: z.string().trim().toLowerCase().email().max(200),
  phone: zPhone,
  password: zPassword,
  accountType: z.enum(['member', 'business_owner']),
  acceptTerms: z.literal(true, { message: 'You must accept the terms and conditions' }),
  acceptPrivacy: z.literal(true, { message: 'You must accept the privacy policy' }),
});

export async function createSession(res: Response, req: Request, userId: string, mfaPending = false) {
  const token = randomToken(32);
  const [u] = await db.select({ accountType: schema.users.accountType }).from(schema.users).where(eq(schema.users.id, userId));
  // Administrators get short sessions (12 h); everyone else 7 days.
  const ttl = u?.accountType === 'admin' ? 12 * 3_600_000 : SESSION_DAYS * 86_400_000;
  await db.insert(schema.sessions).values({
    userId, tokenHash: sha256(token), ip: ipOf(req) ?? null, userAgent: req.headers['user-agent']?.slice(0, 300) ?? null,
    mfaPending, expiresAt: new Date(Date.now() + ttl),
  });
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: ttl, path: '/' });
  return token;
}

async function issueCode(userId: string, purpose: 'email' | 'phone' | 'password_reset', to: string | null) {
  const code = randomDigits(6);
  await db.insert(schema.verificationCodes).values({ userId, purpose, codeHash: sha256(`${userId}:${purpose}:${code}`), expiresAt: new Date(Date.now() + 15 * 60_000) });
  let delivered = false;
  if (to) delivered = await sendDirect(purpose === 'phone' ? 'sms' : 'email', to, 'GAMBER verification code', `Your GAMBER code is ${code}. It expires in 15 minutes.`);
  // Without a configured email/SMS provider, development builds return the code so flows remain testable.
  // Without an SMS/email provider, show the code on screen in development/demo — but never a password-reset code on a
  // production-mode site, where that would let anyone take over any account.
  const show = demoFeatures && !delivered && (purpose !== 'password_reset' || !isProd);
  return show ? { delivered, devCode: code } : { delivered };
}

async function consumeCode(userId: string, purpose: 'email' | 'phone' | 'password_reset', code: string) {
  const [row] = await db.select().from(schema.verificationCodes)
    .where(and(eq(schema.verificationCodes.userId, userId), eq(schema.verificationCodes.purpose, purpose), isNull(schema.verificationCodes.consumedAt), gt(schema.verificationCodes.expiresAt, new Date())))
    .orderBy(desc(schema.verificationCodes.createdAt)).limit(1);
  if (!row || row.attempts >= 5) throw bad('Code is invalid or expired');
  const ok = crypto.timingSafeEqual(Buffer.from(row.codeHash), Buffer.from(sha256(`${userId}:${purpose}:${code}`)));
  if (!ok) {
    await db.update(schema.verificationCodes).set({ attempts: row.attempts + 1 }).where(eq(schema.verificationCodes.id, row.id));
    throw bad('Code is invalid or expired');
  }
  await db.update(schema.verificationCodes).set({ consumedAt: new Date() }).where(eq(schema.verificationCodes.id, row.id));
}

export async function buildMe(user: AuthUser) {
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, user.id));
  const [profile] = await db.select().from(schema.memberProfiles).where(eq(schema.memberProfiles.userId, user.id));
  const [membership] = await db.select().from(schema.memberships).where(eq(schema.memberships.userId, user.id));
  return {
    id: u.id, fullName: u.fullName, email: u.email, phone: u.phone, accountType: u.accountType,
    emailVerified: !!u.emailVerifiedAt, phoneVerified: !!u.phoneVerifiedAt, totpEnabled: u.totpEnabled, hasPin: !!u.pinHash,
    preferredCurrency: u.preferredCurrency,
    roles: user.roles, permissions: user.permissions,
    member: profile ? {
      applicationStatus: profile.applicationStatus, memberNumber: profile.memberNumber, cityId: profile.cityId, countryId: profile.countryId,
      level: membership?.status === 'active' ? membership.level : null, membershipStatus: membership?.status ?? null,
      reviewNote: profile.reviewNote,
    } : null,
    businesses: await businessesForUser(user.id),
  };
}

@Controller('auth')
export class AuthController {
  @Public() @Post('register') @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async register(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const d = parse(RegisterSchema, body);
    const existing = await db.select({ id: schema.users.id }).from(schema.users).where(or(eq(schema.users.email, d.email), eq(schema.users.phone, d.phone)));
    if (existing.length) throw conflict('An account with this email or phone number already exists');
    const now = new Date();
    const user = await db.transaction(async (tx) => {
      const [u] = await tx.insert(schema.users).values({
        fullName: d.fullName, email: d.email, phone: d.phone, passwordHash: await hashSecret(d.password), accountType: d.accountType,
      }).returning();
      if (d.accountType === 'member') {
        await tx.insert(schema.memberProfiles).values({ userId: u.id, applicationStatus: 'draft', termsAcceptedAt: now, privacyAcceptedAt: now });
      }
      await audit(u.id, 'user.registered', 'user', u.id, { accountType: d.accountType }, ipOf(req), tx);
      return u;
    });
    const emailCode = await issueCode(user.id, 'email', user.email);
    const phoneCode = await issueCode(user.id, 'phone', user.phone);
    await createSession(res, req, user.id);
    return { id: user.id, verification: { email: emailCode, phone: phoneCode } };
  }

  @Public() @Post('login') @HttpCode(200) @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const d = parse(z.object({ identifier: z.string().trim().min(3), password: z.string().min(1) }), body);
    const ident = d.identifier.toLowerCase();
    const [u] = await db.select().from(schema.users).where(or(eq(schema.users.email, ident), eq(schema.users.phone, d.identifier.replace(/\s/g, ''))));
    const fail = () => new UnauthorizedException('Incorrect email/phone or password');
    if (!u) { await hashSecret('timing-equaliser'); throw fail(); }
    if (u.lockedUntil && u.lockedUntil > new Date()) throw new UnauthorizedException(`Account temporarily locked. Try again after ${u.lockedUntil.toISOString()}`);
    if (!(await verifySecret(d.password, u.passwordHash))) {
      const failed = u.failedLogins + 1;
      await db.update(schema.users).set({ failedLogins: failed, lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null }).where(eq(schema.users.id, u.id));
      await audit(u.id, 'auth.login_failed', 'user', u.id, { failed }, ipOf(req));
      throw fail();
    }
    if (u.status !== 'active') throw new UnauthorizedException('This account is suspended. Contact GAMBER support.');
    await db.update(schema.users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(schema.users.id, u.id));
    const token = await createSession(res, req, u.id, u.totpEnabled);
    await audit(u.id, 'auth.login', 'user', u.id, {}, ipOf(req));
    return { mfaRequired: u.totpEnabled, ...(req.headers['x-client'] === 'mobile' ? { token } : {}) };
  }

  @Public() @AllowMfaPending() @Post('2fa/verify') @HttpCode(200) @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async verify2fa(@Body() body: unknown, @Req() req: Request) {
    const d = parse(z.object({ code: z.string().regex(/^\d{6}$/) }), body);
    const token = (req as any).cookies?.[SESSION_COOKIE] ?? req.headers.authorization?.slice(7);
    if (!token) throw new UnauthorizedException();
    const [row] = await db.select({ s: schema.sessions, u: schema.users }).from(schema.sessions)
      .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId)).where(eq(schema.sessions.tokenHash, sha256(token)));
    if (!row || !row.s.mfaPending || !row.u.totpSecretEnc) throw new UnauthorizedException();
    if (!verifyTotp(decrypt(row.u.totpSecretEnc)!, d.code)) throw bad('Invalid authentication code');
    await db.update(schema.sessions).set({ mfaPending: false }).where(eq(schema.sessions.id, row.s.id));
    return { ok: true };
  }

  @Public() @Post('logout') @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = (req as any).cookies?.[SESSION_COOKIE];
    if (token) await db.update(schema.sessions).set({ revokedAt: new Date() }).where(eq(schema.sessions.tokenHash, sha256(token)));
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return buildMe(user);
  }

  @Post('verify/resend') @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async resend(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const d = parse(z.object({ purpose: z.enum(['email', 'phone']) }), body);
    return issueCode(user.id, d.purpose, d.purpose === 'email' ? user.email : user.phone);
  }

  @Post('verify') @HttpCode(200)
  async verify(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const d = parse(z.object({ purpose: z.enum(['email', 'phone']), code: z.string().regex(/^\d{6}$/) }), body);
    await consumeCode(user.id, d.purpose, d.code);
    await db.update(schema.users).set(d.purpose === 'email' ? { emailVerifiedAt: new Date() } : { phoneVerifiedAt: new Date() }).where(eq(schema.users.id, user.id));
    return { ok: true };
  }

  @Public() @Post('password/forgot') @HttpCode(200) @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async forgot(@Body() body: unknown) {
    const d = parse(z.object({ identifier: z.string().trim().min(3) }), body);
    const [u] = await db.select().from(schema.users).where(or(eq(schema.users.email, d.identifier.toLowerCase()), eq(schema.users.phone, d.identifier.replace(/\s/g, ''))));
    // Same response whether or not the account exists (no user enumeration).
    if (!u) return { ok: true };
    const r = await issueCode(u.id, 'password_reset', u.email);
    return { ok: true, ...('devCode' in r ? { devCode: r.devCode } : {}) };
  }

  @Public() @Post('password/reset') @HttpCode(200) @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async reset(@Body() body: unknown, @Req() req: Request) {
    const d = parse(z.object({ identifier: z.string().trim().min(3), code: z.string().regex(/^\d{6}$/), password: zPassword }), body);
    const [u] = await db.select().from(schema.users).where(or(eq(schema.users.email, d.identifier.toLowerCase()), eq(schema.users.phone, d.identifier.replace(/\s/g, ''))));
    if (!u) throw bad('Code is invalid or expired');
    await consumeCode(u.id, 'password_reset', d.code);
    await db.update(schema.users).set({ passwordHash: await hashSecret(d.password), failedLogins: 0, lockedUntil: null }).where(eq(schema.users.id, u.id));
    await db.update(schema.sessions).set({ revokedAt: new Date() }).where(eq(schema.sessions.userId, u.id));
    await audit(u.id, 'auth.password_reset', 'user', u.id, {}, ipOf(req));
    return { ok: true };
  }

  @Post('password/change') @HttpCode(200)
  async change(@CurrentUser() user: AuthUser, @Body() body: unknown, @Req() req: Request) {
    const d = parse(z.object({ currentPassword: z.string(), newPassword: zPassword }), body);
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, user.id));
    if (!(await verifySecret(d.currentPassword, u.passwordHash))) throw bad('Current password is incorrect');
    await db.update(schema.users).set({ passwordHash: await hashSecret(d.newPassword) }).where(eq(schema.users.id, user.id));
    // Sign out every other session (e.g. a stolen session cookie stops working).
    await db.update(schema.sessions).set({ revokedAt: new Date() }).where(and(eq(schema.sessions.userId, user.id), ne(schema.sessions.id, user.sessionId), isNull(schema.sessions.revokedAt)));
    await audit(user.id, 'auth.password_changed', 'user', user.id, {}, ipOf(req));
    return { ok: true };
  }

  /** Transaction PIN used to authorise payments. */
  @Post('pin') @HttpCode(200)
  async setPin(@CurrentUser() user: AuthUser, @Body() body: unknown, @Req() req: Request) {
    const d = parse(z.object({ password: z.string(), pin: z.string().regex(/^\d{4,6}$/, 'PIN must be 4–6 digits') }), body);
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, user.id));
    if (!(await verifySecret(d.password, u.passwordHash))) throw bad('Password is incorrect');
    if (/^(\d)\1+$/.test(d.pin) || '0123456789'.includes(d.pin)) throw bad('Choose a less predictable PIN');
    await db.update(schema.users).set({ pinHash: await hashSecret(d.pin) }).where(eq(schema.users.id, user.id));
    await audit(user.id, 'auth.pin_set', 'user', user.id, {}, ipOf(req));
    return { ok: true };
  }

  @Post('2fa/setup')
  async setup2fa(@CurrentUser() user: AuthUser) {
    const secret = base32Encode(crypto.randomBytes(20));
    await db.update(schema.users).set({ totpSecretEnc: encrypt(secret), totpEnabled: false }).where(eq(schema.users.id, user.id));
    return { secret, otpauthUrl: `otpauth://totp/GAMBER:${encodeURIComponent(user.email ?? user.phone ?? user.id)}?secret=${secret}&issuer=GAMBER` };
  }

  @Post('2fa/enable') @HttpCode(200)
  async enable2fa(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const d = parse(z.object({ code: z.string().regex(/^\d{6}$/) }), body);
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, user.id));
    if (!u.totpSecretEnc || !verifyTotp(decrypt(u.totpSecretEnc)!, d.code)) throw bad('Invalid authentication code');
    await db.update(schema.users).set({ totpEnabled: true }).where(eq(schema.users.id, user.id));
    await audit(user.id, 'auth.2fa_enabled', 'user', user.id);
    return { ok: true };
  }

  @Post('2fa/disable') @HttpCode(200)
  async disable2fa(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const d = parse(z.object({ password: z.string() }), body);
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, user.id));
    if (!(await verifySecret(d.password, u.passwordHash))) throw bad('Password is incorrect');
    await db.update(schema.users).set({ totpEnabled: false, totpSecretEnc: null }).where(eq(schema.users.id, user.id));
    await db.update(schema.sessions).set({ revokedAt: new Date() }).where(and(eq(schema.sessions.userId, user.id), ne(schema.sessions.id, user.sessionId), isNull(schema.sessions.revokedAt)));
    await audit(user.id, 'auth.2fa_disabled', 'user', user.id);
    return { ok: true };
  }
}
