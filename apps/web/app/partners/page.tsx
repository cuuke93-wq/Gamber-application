'use client';
import Link from 'next/link';
import { PublicShell } from '@/components/shell';
import { FeatureGrid, InquiryForm, PageHero, Section } from '@/components/marketing';

export default function PartnersPage() {
  return (
    <PublicShell>
      <PageHero eyebrow="Become a GAMBER partner" title="Grow with a membership network."
        lead="GAMBER partners bring members through their doors — shops, pharmacies, restaurants, hospitals and hotels — and the payment, banking and community partners who help the network stand."
        actions={<><Link href="/business-registration" className="btn-primary px-6 py-3 text-base">Register a business</Link><a href="#enquire" className="btn-secondary px-6 py-3 text-base">Partnership enquiry</a></>} />

      <Section eyebrow="Ways to partner" title="Choose the partnership that fits">
        <div className="grid gap-4 md:grid-cols-3">
          {[
            ['Merchants', 'Shops, supermarkets, pharmacies, restaurants, coffee shops and service providers.', '/business-registration', 'Register a business'],
            ['Hospitals & clinics', 'Online appointments, queue management and a waiting-room display.', '/hospital-registration', 'Hospital registration'],
            ['Hotels', 'Rooms, availability, reservations and VIP privileges.', '/hotel-registration', 'Hotel registration'],
          ].map(([t, d, href, cta]) => (
            <div key={t} className="card flex flex-col p-6"><div className="font-display text-xl font-bold">{t}</div><p className="mt-2 flex-1 text-sm text-ink/70 dark:text-chalk/70">{d}</p><Link href={href} className="btn-secondary mt-5 self-start">{cta} →</Link></div>
          ))}
        </div>
      </Section>

      <Section eyebrow="Why GAMBER" title="What partners get">
        <FeatureGrid items={[
          ['👥', 'Verified customers', 'Every member is identity-verified before they can shop.'],
          ['⌗', 'Signed QR payments', 'Static and dynamic QR codes, confirmed with the payment provider — never by screenshot.'],
          ['🧾', 'Clear settlements', 'Ledger-backed settlement statements with transparent commission.'],
          ['📣', 'Promotion', 'Featured listings, featured products and campaigns in the marketplace.'],
          ['👩‍💼', 'Staff accounts', 'Give cashiers, managers and receptionists only the permissions they need.'],
          ['📊', 'Reports', 'Sales, orders, transactions and customer insight in your dashboard.'],
        ]} />
      </Section>

      <Section eyebrow="Strategic partners" title="Payments, banking and institutions" lead="We work with mobile-money operators, banks, card processors and public institutions in Somalia and Kenya. Each payment provider is switched on only after a merchant agreement, certification and the required approvals.">
        <div className="flex flex-wrap gap-2">
          {['EVC Plus', 'eDahab', 'Sahal', 'ZAAD', 'M-Pesa', 'Airtel Money', 'Banks', 'Visa / Mastercard'].map((p) => <span key={p} className="rounded-full bg-white px-4 py-2 text-sm font-semibold ring-1 ring-chalk-200 dark:bg-ink-800 dark:ring-white/10">{p}</span>)}
        </div>
        <p className="mt-3 text-xs text-ink/55 dark:text-chalk/55">Names indicate planned integrations, not current partnerships or endorsements.</p>
      </Section>

      <section id="enquire" className="mx-auto grid max-w-7xl scroll-mt-24 gap-8 px-4 py-10 md:grid-cols-[1fr_1.2fr]">
        <div><div className="label">Partnership enquiry</div><h2 className="mt-2 font-display text-3xl font-bold">Let&apos;s talk</h2><p className="mt-3 text-ink/70 dark:text-chalk/70">Tell us who you are and how you would like to work with GAMBER. Our partnerships team will get back to you.</p></div>
        <InquiryForm kind="partnership" organisationLabel="Organisation" topics={['Merchant partnership', 'Payment provider / bank', 'Advertising & promotions', 'Institutional partnership', 'Other']} />
      </section>
    </PublicShell>
  );
}
