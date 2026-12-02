'use client';
import type { ReactNode } from 'react';
import { BusinessShell } from '@/components/role-shells';
import { Loading } from '@/components/ui';
import { useRequireAuth } from '@/lib/hooks';

export default function BusinessLayout({ children }: { children: ReactNode }) {
  const { ready } = useRequireAuth();
  if (!ready) return <Loading />;
  return <BusinessShell>{children}</BusinessShell>;
}
