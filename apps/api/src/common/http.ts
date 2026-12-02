import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';

/** Validate an untrusted payload with zod; returns typed data or throws 400 with field errors. */
export function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new BadRequestException({
      message: 'Validation failed',
      errors: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return r.data;
}

export const notFound = (what = 'Resource') => new NotFoundException(`${what} not found`);
export const forbidden = (msg = 'You do not have permission to perform this action') => new ForbiddenException(msg);
export const conflict = (msg: string) => new ConflictException(msg);
export const bad = (msg: string) => new BadRequestException(msg);

export function ipOf(req: Request): string | undefined {
  return (req.ip || req.socket?.remoteAddress) ?? undefined;
}

/* Shared zod building blocks */
export const zId = z.string().uuid();
export const zMoneyMajor = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = typeof v === 'number' ? v.toFixed(2) : v.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) { ctx.addIssue({ code: 'custom', message: 'Enter an amount with up to 2 decimals' }); return z.NEVER; }
  const [i, f = ''] = s.split('.');
  return Number(i) * 100 + Number((f + '00').slice(0, 2));
});
export const zCurrency = z.enum(['USD', 'SOS', 'KES']);
export const zPage = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export const zPhone = z.string().trim().regex(/^\+?[0-9 ]{7,16}$/, 'Enter a valid phone number').transform((s) => s.replace(/\s/g, ''));
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const zTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
export const zText = (max = 500) => z.string().trim().max(max);

export function paged<T>(rows: T[], total: number, page: number, pageSize: number) {
  return { items: rows, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}
