'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from './api';

/* ───────── Data fetching ───────── */
export function useApi<T = any>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!!path);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) { setLoading(false); return; }
    const n = ++seq.current;
    setLoading(true);
    try {
      const d = await api<T>(path);
      if (n === seq.current) { setData(d); setError(null); }
    } catch (e: any) {
      if (n === seq.current) setError(e);
    } finally {
      if (n === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => { load(); }, [load]);
  return { data, error, loading, reload: load, setData };
}

/** Polls an endpoint while `active` is true (e.g. waiting for a provider callback). */
export function usePoll(fn: () => void, ms: number, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
  }, [fn, ms, active]);
}

/* ───────── Auth ───────── */
export interface Me {
  id: string; fullName: string; email: string | null; phone: string | null; accountType: 'member' | 'business_owner' | 'staff' | 'admin';
  emailVerified: boolean; phoneVerified: boolean; totpEnabled: boolean; hasPin: boolean; roles: string[]; permissions: string[];
  member: null | { applicationStatus: string; memberNumber: string | null; level: 'standard' | 'vip' | null; membershipStatus: string | null; cityId: string | null; countryId: string | null; reviewNote: string | null };
  businesses: { id: string; name: string; kind: string; status: string; code: string; currency: string; slug: string; role: string; permissions: string[] }[];
}
const AuthCtx = createContext<{ me: Me | null; loading: boolean; refresh: () => Promise<void>; logout: () => Promise<void> }>({ me: null, loading: true, refresh: async () => {}, logout: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try { setMe(await api<Me>('/auth/me')); } catch { setMe(null); } finally { setLoading(false); }
  }, []);
  const logout = useCallback(async () => { await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {}); setMe(null); window.location.href = '/'; }, []);
  useEffect(() => { refresh(); }, [refresh]);
  return <AuthCtx.Provider value={{ me, loading, refresh, logout }}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);

export function homeFor(me: Me | null) {
  if (!me) return '/login';
  if (me.accountType === 'admin') return '/admin';
  if (me.accountType === 'member') return '/member';
  if (me.businesses.length) return `/business/${me.businesses[0].id}`;
  return me.accountType === 'business_owner' ? '/business/register' : '/login';
}

/** Redirects to login when signed out; optional predicate for role checks. */
export function useRequireAuth(check?: (me: Me) => boolean) {
  const { me, loading } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (loading) return;
    if (!me) router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
    else if (check && !check(me)) router.replace(homeFor(me));
  }, [me, loading, router, check]);
  return { me, ready: !loading && !!me && (!check || check(me)) };
}

/* ───────── Toasts ───────── */
type Toast = { id: number; kind: 'success' | 'error' | 'info'; text: string };
const ToastCtx = createContext<(kind: Toast['kind'], text: string) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="no-print fixed inset-x-0 bottom-20 z-[100] flex flex-col items-center gap-2 px-4 md:bottom-6 md:items-end">
        {toasts.map((t) => (
          <div key={t.id} role="status" className={`animate-rise max-w-md rounded-xl px-4 py-3 text-sm font-medium shadow-lg ${t.kind === 'error' ? 'bg-danger text-white' : t.kind === 'success' ? 'bg-ink text-chalk' : 'bg-hide text-chalk'}`}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Wraps an async action with a busy flag and error toast. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
    setBusy(true);
    try {
      const r = await fn();
      if (success) toast('success', success);
      return r;
    } catch (e: any) {
      toast('error', e?.errors?.length ? e.errors.map((x: any) => `${x.path}: ${x.message}`).join('; ') : e?.message ?? 'Something went wrong');
      return undefined;
    } finally { setBusy(false); }
  }, [toast]);
  return { busy, run };
}

/* ───────── Theme ───────── */
export function useTheme() {
  const [dark, setDark] = useState(false);
  useEffect(() => { setDark(document.documentElement.classList.contains('dark')); }, []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('gamber-theme', next ? 'dark' : 'light');
  };
  return { dark, toggle };
}

/* ───────── Environment (demo banner) ───────── */
let envPromise: Promise<{ demo: boolean; paymentMode: string }> | null = null;
export function useEnvironment() {
  const [env, setEnv] = useState<{ demo: boolean; paymentMode: string } | null>(null);
  useEffect(() => {
    envPromise ??= api('/health').catch(() => ({ demo: false, paymentMode: 'live' }));
    envPromise.then(setEnv);
  }, []);
  return env;
}
