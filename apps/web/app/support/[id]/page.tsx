'use client';
import { use } from 'react';
import { RoleShell } from '@/components/role-shells';
import { TicketThread } from '@/components/support';
import { Loading } from '@/components/ui';
import { useRequireAuth } from '@/lib/hooks';

export default function Ticket({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { ready } = useRequireAuth();
  if (!ready) return <Loading />;
  return <RoleShell><TicketThread id={id} back="/support" /></RoleShell>;
}
