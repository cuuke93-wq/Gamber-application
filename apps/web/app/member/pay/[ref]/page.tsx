'use client';
import { use } from 'react';
import { PaymentView } from '@/components/payment-view';

export default function PayPage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = use(params);
  return <PaymentView reference={ref} />;
}
