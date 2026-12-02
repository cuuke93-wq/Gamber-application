'use client';
import Link from 'next/link';
import { PublicShell } from '@/components/shell';
import { Checklist, CtaBand, FeatureGrid, InquiryForm, PageHero, Section, StartBusinessRegistration, Steps } from '@/components/marketing';

export default function HotelRegistrationPage() {
  return (
    <PublicShell>
      <PageHero eyebrow="Hotels" title="Fill rooms with verified guests."
        lead="Put your hotel in front of GAMBER members in Garowe, Mogadishu and Nairobi. Manage rooms, prices and availability, take reservations and offer VIP privileges — with double bookings blocked by design."
        actions={<><StartBusinessRegistration kind="hotel" label="Register your hotel" /><a href="#enquire" className="btn-secondary px-6 py-3 text-base">Talk to our team</a></>} />

      <Section eyebrow="What you get" title="Everything to run reservations">
        <FeatureGrid items={[
          ['🛏', 'Room types & rooms', 'Descriptions, photos, capacity and nightly prices in USD, SOS or KES.'],
          ['📅', 'Availability calendar', 'Block rooms for maintenance and see occupancy at a glance.'],
          ['🔒', 'No double bookings', 'A database rule makes it impossible to book the same room for overlapping nights.'],
          ['✅', 'Confirmations', 'Guests receive a booking confirmation; you see every reservation, check-in and check-out.'],
          ['★', 'VIP privileges', 'Configure what VIP members receive — late checkout, upgrades when available, welcome drinks.'],
          ['📈', 'Analytics', 'Occupancy, revenue and guest history for your property.'],
        ]} />
      </Section>

      <Section eyebrow="How to join" title="Registration in four steps">
        <Steps items={[['Create an owner account', 'Use the details of the owner or general manager.'], ['Submit your application', 'Hotel details, location, registration number and owner identification.'], ['Upload documents', 'Business registration, tourism or hotel licence where required, and owner ID.'], ['Get verified, then go live', 'Add room types, rooms and prices, invite front-desk staff and start taking reservations.']]} />
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="card p-6"><div className="font-display text-lg font-bold">Documents you will need</div><div className="mt-3 text-sm text-ink/80 dark:text-chalk/80"><Checklist items={['Business registration certificate', 'Hotel / tourism operating licence where applicable', 'Owner or director ID / passport', 'Bank or mobile-money account for settlements']} /></div></div>
          <div className="card p-6"><div className="font-display text-lg font-bold">Already registered?</div><p className="mt-2 text-sm text-ink/70 dark:text-chalk/70">Sign in to track approval, upload documents and manage rooms and reservations.</p><Link href="/login" className="btn-secondary mt-4">Sign in</Link></div>
        </div>
      </Section>

      <section id="enquire" className="mx-auto grid max-w-7xl scroll-mt-24 gap-8 px-4 py-10 md:grid-cols-[1fr_1.2fr]">
        <div><div className="label">Questions first?</div><h2 className="mt-2 font-display text-3xl font-bold">Talk to our hotel partnerships team</h2><p className="mt-3 text-ink/70 dark:text-chalk/70">We can help with setup, room import, VIP privileges and pricing plans.</p></div>
        <InquiryForm kind="hotel" organisationLabel="Hotel name" topics={['List our hotel', 'VIP privileges', 'Pricing and subscriptions', 'Other']} />
      </section>

      <CtaBand title="Ready to register?" lead="It takes about 10 minutes. You can save and finish later."><StartBusinessRegistration kind="hotel" label="Register your hotel" className="btn-secondary !bg-chalk !text-hide px-6 py-3" /></CtaBand>
    </PublicShell>
  );
}
