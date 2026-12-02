'use client';
import Link from 'next/link';
import { RoleShell } from '@/components/role-shells';
import { Badge, Empty, Loading, PageHeader } from '@/components/ui';
import { LogoMark } from '@/components/brand';
import { useAuth, useRequireAuth } from '@/lib/hooks';

export default function MyBusinesses() {
  const { ready } = useRequireAuth();
  const { me } = useAuth();
  if (!ready || !me) return <Loading />;
  return (
    <RoleShell>
      <PageHeader title="My businesses" action={me.accountType !== 'staff' && <Link href="/business/register" className="btn-primary">Register a business</Link>} />
      {!me.businesses.length ? <Empty title="No businesses yet" action={<Link href="/business/register" className="btn-primary">Register your business</Link>}>Register your shop, pharmacy, restaurant, hospital or hotel to accept GAMBER members.</Empty> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {me.businesses.map((b) => (
            <Link key={b.id} href={`/business/${b.id}`} className="card flex items-center gap-4 p-5 hover:ring-acacia">
              <LogoMark size={48} />
              <div className="min-w-0 flex-1"><div className="font-display font-bold">{b.name}</div><div className="text-sm capitalize text-ink/60">{b.kind} · {b.role.replace('_', ' ')}</div></div>
              <Badge status={b.status} />
            </Link>
          ))}
        </div>
      )}
    </RoleShell>
  );
}
