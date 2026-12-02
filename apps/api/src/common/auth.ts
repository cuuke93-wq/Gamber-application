import {
  CanActivate, ExecutionContext, Inject, Injectable, SetMetadata, UnauthorizedException, ForbiddenException, createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { db, schema } from '../db/db';
import { sha256 } from './crypto';

import { isProd } from '../config';

// '__Host-' prefix (production, HTTPS only): the browser refuses the cookie unless Secure, Path=/ and host-only.
export const SESSION_COOKIE = isProd ? '__Host-gamber_session' : 'gamber_session';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  accountType: 'member' | 'business_owner' | 'staff' | 'admin';
  permissions: string[];
  roles: string[];
  sessionId: string;
}

export const Public = () => SetMetadata('isPublic', true);
/** Requires ALL listed platform permissions. */
export const Perms = (...perms: string[]) => SetMetadata('perms', perms);
export const AllowMfaPending = () => SetMetadata('allowMfaPending', true);
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function extractToken(req: Request): { token: string | null; viaCookie: boolean } {
  const cookie = (req as any).cookies?.[SESSION_COOKIE];
  if (cookie) return { token: cookie, viaCookie: true };
  const h = req.headers.authorization;
  if (h?.startsWith('Bearer ')) return { token: h.slice(7), viaCookie: false };
  return { token: null, viaCookie: false };
}

export async function loadUserFromToken(token: string): Promise<(AuthUser & { mfaPending: boolean }) | null> {
  const [row] = await db
    .select({ s: schema.sessions, u: schema.users })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(and(eq(schema.sessions.tokenHash, sha256(token)), isNull(schema.sessions.revokedAt), gt(schema.sessions.expiresAt, new Date())))
    .limit(1);
  if (!row || row.u.status !== 'active') return null;
  const perms = await db.execute<{ role: string; perm: string | null }>(sql`
    select r.code as role, rp.permission_code as perm from user_roles ur
    join roles r on r.id = ur.role_id
    left join role_permissions rp on rp.role_id = r.id
    where ur.user_id = ${row.u.id}`);
  return {
    id: row.u.id, fullName: row.u.fullName, email: row.u.email, phone: row.u.phone, accountType: row.u.accountType,
    roles: [...new Set(perms.rows.map((p) => p.role))],
    permissions: [...new Set(perms.rows.map((p) => p.perm).filter(Boolean) as string[])],
    sessionId: row.s.id, mfaPending: row.s.mfaPending,
  };
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(Reflector) private reflector: Reflector) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const isPublic = this.reflector.getAllAndOverride<boolean>('isPublic', [ctx.getHandler(), ctx.getClass()]);
    const { token, viaCookie } = extractToken(req);

    if (token) {
      // CSRF defence: cookie-authenticated state changes must carry a custom header, which
      // browsers will not send cross-origin without a CORS preflight that we reject.
      if (viaCookie && !SAFE_METHODS.has(req.method) && req.headers['x-requested-with'] !== 'gamber') {
        throw new ForbiddenException('Missing CSRF header');
      }
      const user = await loadUserFromToken(token);
      if (user) {
        const allowMfa = this.reflector.getAllAndOverride<boolean>('allowMfaPending', [ctx.getHandler(), ctx.getClass()]);
        if (user.mfaPending && !allowMfa) {
          if (!isPublic) throw new UnauthorizedException('Two-factor verification required');
        } else {
          req.user = user;
        }
      }
    }
    if (isPublic) return true;
    if (!req.user) throw new UnauthorizedException('Please sign in');

    const perms = this.reflector.getAllAndOverride<string[]>('perms', [ctx.getHandler(), ctx.getClass()]);
    if (perms?.length && !perms.every((p) => req.user!.permissions.includes(p))) {
      throw new ForbiddenException('You do not have permission to perform this action');
    }
    return true;
  }
}

export function hasPerm(u: AuthUser | undefined, p: string) {
  return !!u?.permissions.includes(p);
}
