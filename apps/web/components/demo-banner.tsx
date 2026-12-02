'use client';
import { useEnvironment } from '@/lib/hooks';

/** Always-visible notice on demo / test deployments so nobody mistakes them for the live service. */
export function DemoBanner() {
  const env = useEnvironment();
  if (!env?.demo) return null;
  return (
    <div className="no-print sticky top-0 z-[60] bg-sky-800 px-4 py-1.5 text-center text-xs font-semibold text-white">
      DEMO ENVIRONMENT · Payments are simulated (no real money) · Use test data only · Data may be reset at any time
    </div>
  );
}
