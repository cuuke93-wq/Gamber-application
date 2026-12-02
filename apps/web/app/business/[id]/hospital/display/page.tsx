'use client';
import { useBusiness } from '@/components/role-shells';
import { Card, Loading, Notice, PageHeader } from '@/components/ui';
import { today } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function DisplaySetup() {
  const { id } = useBusiness();
  const { data } = useApi(`/businesses/${id}/queue?date=${today()}`);
  if (!data) return <Loading />;
  const url = typeof window !== 'undefined' ? `${window.location.origin}/display/${data.displayToken}` : '';
  return (
    <>
      <PageHeader title="Live queue display" subtitle="Show current and next queue numbers on a reception TV or monitor." />
      <Card>
        <p>Open this link full-screen on the reception TV. It updates automatically and shows only queue numbers and doctor names — never patient names or medical information.</p>
        <div className="mt-4 break-all rounded-xl bg-chalk p-3 font-mono text-sm dark:bg-white/5">{url}</div>
        <div className="mt-4 flex gap-2"><a href={url} target="_blank" rel="noreferrer" className="btn-primary">Open display</a><button className="btn-secondary" onClick={() => navigator.clipboard.writeText(url)}>Copy link</button></div>
        <div className="mt-4"><Notice tone="warning">Treat this link like a key: anyone with it can view your live queue numbers.</Notice></div>
      </Card>
    </>
  );
}
