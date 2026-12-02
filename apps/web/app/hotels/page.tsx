'use client';
import { SmartShell } from '@/components/smart-shell';
import { Directory } from '@/components/directory';

export default function Hotels() {
  return <SmartShell><Directory kind="hotel" title="Hotels" subtitle="Member rates at participating hotels, plus VIP privileges for VIP members." /></SmartShell>;
}
