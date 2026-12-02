'use client';
import { use } from 'react';
import { ReceiptView } from '@/components/receipt';
import { Loading } from '@/components/ui';
import { useRequireAuth } from '@/lib/hooks';

/** Receipt view for business staff and administrators. */
export default function Receipt({ params }: { params: Promise<{ number: string }> }) {
  const { number } = use(params);
  const { ready } = useRequireAuth();
  if (!ready) return <Loading />;
  return <div className="px-4 py-8"><ReceiptView number={number} /></div>;
}
