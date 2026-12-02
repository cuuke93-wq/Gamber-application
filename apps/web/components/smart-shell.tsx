'use client';
import type { ReactNode } from 'react';
import { useAuth } from '@/lib/hooks';
import { MemberShell, PublicShell } from './shell';
import { Loading } from './ui';

/** Shows the member app shell for signed-in members and the public site chrome for everyone else. */
export function SmartShell({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  if (loading) return <Loading />;
  if (me?.accountType === 'member') return <MemberShell>{children}</MemberShell>;
  return <PublicShell><div className="mx-auto max-w-7xl px-4 py-8">{children}</div></PublicShell>;
}
