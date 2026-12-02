'use client';
/** Thin client for the GAMBER API (same-origin via Next rewrites; cookie session + CSRF header). */
export class ApiError extends Error {
  constructor(public status: number, message: string, public errors?: { path: string; message: string }[]) { super(message); }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData; signal?: AbortSignal } = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-requested-with': 'gamber' };
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(opts.body); }
  const res = await fetch(`/api${path}`, { method: opts.method ?? (body ? 'POST' : 'GET'), headers, body, credentials: 'same-origin', signal: opts.signal, cache: 'no-store' });
  const ct = res.headers.get('content-type') ?? '';
  const data = ct.includes('json') ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) {
    const msg = typeof data === 'object' && data ? (Array.isArray(data.message) ? data.message.join(', ') : data.message) : String(data || res.statusText);
    throw new ApiError(res.status, msg || 'Request failed', data?.errors);
  }
  return data as T;
}

export const post = <T = any>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: body ?? {} });
export const patch = <T = any>(path: string, body?: unknown) => api<T>(path, { method: 'PATCH', body: body ?? {} });
export const put = <T = any>(path: string, body?: unknown) => api<T>(path, { method: 'PUT', body: body ?? {} });
export const del = <T = any>(path: string) => api<T>(path, { method: 'DELETE' });
export function upload<T = any>(path: string, file: File, fields: Record<string, string> = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', file);
  return api<T>(path, { method: 'POST', form });
}

export const fileUrl = (id?: string | null) => (id ? `/api/files/public/${id}` : null);
export const privateFileUrl = (id?: string | null) => (id ? `/api/files/${id}` : null);
