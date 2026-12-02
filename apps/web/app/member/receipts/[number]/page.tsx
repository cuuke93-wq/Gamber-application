'use client';
import { use } from 'react';
import { ReceiptView } from '@/components/receipt';

export default function MemberReceipt({ params }: { params: Promise<{ number: string }> }) {
  const { number } = use(params);
  return <ReceiptView number={number} />;
}
