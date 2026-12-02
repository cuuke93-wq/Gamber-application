'use client';
import { use } from 'react';
import { TicketThread } from '@/components/support';

export default function Ticket({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <TicketThread id={id} back="/member/support" />;
}
