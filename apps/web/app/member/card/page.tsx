'use client';
import { MembershipCard } from '@/components/brand';
import { Badge, Card, Empty, KV, Loading, PageHeader, QrSvg } from '@/components/ui';
import { privateFileUrl } from '@/lib/api';
import { date, humanize } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function CardPage() {
  const { data, error, loading } = useApi('/members/card');
  if (loading) return <Loading />;
  if (error || !data) return <Empty title="No card yet">Your digital membership card is issued once your application is approved.</Empty>;
  return (
    <>
      <PageHeader title="Membership card" subtitle="Show this card or its QR code at participating businesses." action={<button className="btn-secondary no-print" onClick={() => window.print()}>Print / save</button>} />
      <div className="grid gap-8 lg:grid-cols-2">
        <div className="space-y-6">
          <MembershipCard card={{ ...data, photoUrl: privateFileUrl(data.photoFileId), qrSvg: data.qr.svg }} />
          <Card title="Card details">
            <KV items={[['Member ID', <span className="font-mono">{data.memberNumber}</span>], ['Name', data.fullName], ['Membership', <Badge status={data.level}>{humanize(data.level)}</Badge>], ['Status', <Badge status={data.status} />], ['Issued', date(data.issuedAt)], ['Expires', data.expiresAt ? date(data.expiresAt) : 'No expiry'], ['Home city', data.city]]} />
          </Card>
        </div>
        <Card title="Verification QR">
          <div className="flex flex-col items-center gap-4">
            <QrSvg svg={data.qr.svg} size={280} />
            <p className="max-w-sm text-center text-sm text-ink/65">Businesses scan this code to verify your membership. The code is signed by GAMBER and cannot be forged; it is replaced if your card is reissued.</p>
          </div>
        </Card>
      </div>
    </>
  );
}
