'use client';
import { SmartShell } from '@/components/smart-shell';
import { Directory } from '@/components/directory';

export default function Hospitals() {
  return <SmartShell><Directory kind="hospital" title="Hospitals & clinics" subtitle="Choose a hospital, department and doctor, then book a time. You receive a queue number instantly." /></SmartShell>;
}
