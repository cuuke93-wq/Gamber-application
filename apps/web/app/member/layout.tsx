'use client';
import type { ReactNode } from 'react';
import { MemberShell } from '@/components/shell';
import { Loading } from '@/components/ui';
import { useRequireAuth } from '@/lib/hooks';

const isMember = (me: any) => me.accountType === 'member';

export default function MemberLayout({ children }: { children: ReactNode }) {
  const { ready } = useRequireAuth(isMember);
  if (!ready) return <Loading />;
  return <MemberShell>{children}</MemberShell>;
}
