'use client';
import type { ReactNode } from 'react';
import { AdminShell } from '@/components/role-shells';
import { Loading } from '@/components/ui';
import { useRequireAuth } from '@/lib/hooks';

const isAdmin = (me: any) => me.accountType === 'admin';

export default function AdminLayout({ children }: { children: ReactNode }) {
  const { ready } = useRequireAuth(isAdmin);
  if (!ready) return <Loading />;
  return <AdminShell>{children}</AdminShell>;
}
