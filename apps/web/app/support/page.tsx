'use client';
import { RoleShell } from '@/components/role-shells';
import { SupportList } from '@/components/support';
import { Loading } from '@/components/ui';
import { useRequireAuth } from '@/lib/hooks';

export default function Support() {
  const { ready } = useRequireAuth();
  if (!ready) return <Loading />;
  return <RoleShell><SupportList base="/support" /></RoleShell>;
}
