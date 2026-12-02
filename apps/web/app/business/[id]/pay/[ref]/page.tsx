'use client';
import { use } from 'react';
import { PaymentView } from '@/components/payment-view';

/** Business owners pay subscriptions and advertising through the same verified payment flow. */
export default function BusinessPay({ params }: { params: Promise<{ id: string; ref: string }> }) {
  const { id, ref } = use(params);
  return <PaymentView reference={ref} doneHref={`/business/${id}`} />;
}
