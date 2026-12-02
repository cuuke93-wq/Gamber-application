'use client';
import Link from 'next/link';
import { PublicShell } from '@/components/shell';
import { MembershipCard } from '@/components/brand';
import { Checklist, CtaBand, PageHero, Section, Steps } from '@/components/marketing';

export default function MembershipPage() {
  return (
    <PublicShell>
      <PageHero eyebrow="Membership benefits" title={<>Standard is free.<br />VIP is earned.</>}
        lead="Every verified GAMBER member saves at participating businesses across Garowe, Mogadishu and Nairobi. Spend USD 300 equivalent in one calendar month and you move up to VIP."
        actions={<><Link href="/register" className="btn-primary px-6 py-3 text-base">Join GAMBER</Link><Link href="/market" className="btn-secondary px-6 py-3 text-base">See member prices</Link></>}
        aside={<div className="w-full max-w-sm"><MembershipCard card={{ fullName: 'Your name here', memberNumber: 'GXXX-0000', level: 'standard', status: 'active' }} showQr={false} /></div>} />

      <Section eyebrow="Two levels" title="Compare memberships">
        <div className="grid gap-5 md:grid-cols-2">
          <div className="card flex flex-col p-7">
            <div className="flex items-center justify-between"><h3 className="font-display text-2xl font-bold">Standard</h3><span className="rounded-full bg-hide px-3 py-1 text-sm font-bold text-chalk">Free</span></div>
            <p className="mt-2 text-sm text-ink/65 dark:text-chalk/65">For every verified member.</p>
            <div className="mt-5 text-ink/85 dark:text-chalk/85"><Checklist items={['5% off eligible products and services', 'Every participating business, hotel, hospital and restaurant', 'Scan-to-pay QR payments and digital receipts', 'Hospital appointments and hotel reservations', 'Shopping history and VIP progress tracker']} /></div>
            <Link href="/membership/standard" className="btn-secondary mt-6 self-start">Standard membership →</Link>
          </div>
          <div className="flex flex-col rounded-2xl p-7 text-chalk shadow-lg" style={{ background: 'linear-gradient(135deg,#1F1A16,#5a3018)' }}>
            <div className="flex items-center justify-between"><h3 className="font-display text-2xl font-bold">VIP</h3><span className="rounded-full bg-ink px-3 py-1 text-sm font-bold text-acacia ring-1 ring-acacia/50">Earned at $300 / month</span></div>
            <p className="mt-2 text-sm text-chalk/65">For members who shop with GAMBER the most.</p>
            <div className="mt-5 text-chalk/90"><Checklist star items={['10% off eligible categories', 'VIP privileges at participating hotels and hospitals', 'VIP-only promotions', 'Apply for VIP Credit (Buy Now, Pay Later)', 'Priority support and the VIP card']} /></div>
            <Link href="/membership/vip" className="btn-secondary mt-6 self-start !bg-chalk !text-hide">VIP membership →</Link>
          </div>
        </div>
      </Section>

      <Section eyebrow="Discounts" title="What you save, by category" lead="Discounts are set by GAMBER and can vary by city, business or promotion. They are calculated on our servers at checkout — you always see the original price, your saving and the final price.">
        <div className="overflow-x-auto"><table className="table-base card"><thead><tr><th>Category</th><th>Standard</th><th>VIP</th></tr></thead><tbody>
          {[['Groceries, supermarkets, coffee shops, cosmetics, pharmacies, restaurants', '5%', '10%'], ['Electronics, clothing, professional services', '5%', 'Up to 10% (per business)'], ['Hotels and hospitals', '5% where offered', 'VIP privileges']].map((r) => <tr key={r[0]}>{r.map((c) => <td key={c}>{c}</td>)}</tr>)}
        </tbody></table></div>
        <p className="mt-3 text-sm text-ink/60 dark:text-chalk/60">Discounts do not stack unless a promotion says so. Some products may be excluded by the business.</p>
      </Section>

      <Section eyebrow="Getting started" title="From sign-up to savings">
        <Steps items={[['Create an account', 'Name, phone, email and a password.'], ['Apply', 'Personal details, location, ID document, employment and a guarantor.'], ['Get verified', 'Our team reviews your application and issues your Member ID and card.'], ['Shop and save', 'Scan to pay or order online — your discount is applied automatically.']]} />
      </Section>

      <CtaBand title="Ready to save?" lead="Standard membership is free. Verification usually takes one to two working days.">
        <Link href="/register" className="btn-secondary !bg-chalk !text-hide px-6 py-3">Join GAMBER</Link>
        <Link href="/faq" className="btn-ghost px-6 py-3 !text-chalk">Read the FAQ</Link>
      </CtaBand>
    </PublicShell>
  );
}
