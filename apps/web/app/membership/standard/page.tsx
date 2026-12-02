'use client';
import Link from 'next/link';
import { PublicShell } from '@/components/shell';
import { MembershipCard } from '@/components/brand';
import { Checklist, CtaBand, FeatureGrid, PageHero, Section, Steps } from '@/components/marketing';
import { useAuth } from '@/lib/hooks';

export default function StandardMembershipPage() {
  const { me } = useAuth();
  const member = me?.accountType === 'member';
  return (
    <PublicShell>
      <PageHero eyebrow="Standard membership" title="5% off, everywhere GAMBER is accepted."
        lead="Standard membership is free for every verified member. Use one digital card at shops, pharmacies, restaurants, hospitals and hotels in every launch city."
        actions={member ? <Link href="/member/card" className="btn-primary px-6 py-3 text-base">Open my membership card</Link> : <><Link href="/register" className="btn-primary px-6 py-3 text-base">Become a member — free</Link><Link href="/login" className="btn-secondary px-6 py-3 text-base">Sign in</Link></>}
        aside={<div className="w-full max-w-sm"><MembershipCard card={{ fullName: 'Your name here', memberNumber: 'GXXX-0000', level: 'standard', status: 'active' }} showQr={false} /></div>} />

      <Section eyebrow="What's included" title="Everything a Standard member gets">
        <FeatureGrid items={[
          ['%', '5% eligible discount', 'Applied automatically at checkout and when you scan to pay. You always see the original price and your saving.'],
          ['▭', 'Digital membership card', 'A signed card with your Member ID and QR code that businesses can verify at the counter.'],
          ['⌗', 'Scan & pay', 'Scan a business QR, confirm the amount and pay with your PIN. Every payment produces a digital receipt.'],
          ['🛍', 'Online marketplace', 'Browse verified businesses, add to cart, place orders and track their status.'],
          ['✚', 'Hospital appointments', 'Book a doctor, get a digital ticket and follow your queue number live.'],
          ['🛏', 'Hotel reservations', 'Check availability, reserve a room and keep your booking confirmation in the app.'],
        ]} />
      </Section>

      <Section eyebrow="Eligibility" title="Who can join">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="card p-6 text-ink/85 dark:text-chalk/85"><Checklist items={['Residents of a GAMBER launch city (Garowe, Mogadishu or Nairobi)', 'A valid national ID or passport', 'A working mobile number and email address', 'Employment or income details and one financial guarantor']} /></div>
          <div className="card p-6"><div className="font-display text-lg font-bold">Your data is protected</div><p className="mt-2 text-sm text-ink/70 dark:text-chalk/70">ID numbers, salary and guarantor details are encrypted and visible only to authorised verification staff. Businesses see your Member ID and what you bought from them — never your personal documents.</p><Link href="/privacy" className="link mt-3 inline-block text-sm">Privacy policy →</Link></div>
        </div>
      </Section>

      <Section eyebrow="Next level" title="On your way to VIP">
        <Steps items={[['Shop as usual', 'Every settled purchase counts towards VIP, in USD equivalent.'], ['Track progress', 'Your dashboard shows how much you have spent this month and what remains.'], ['Reach $300', 'Hit USD 300 equivalent in one calendar month to qualify for VIP.']]} />
        <Link href="/membership/vip" className="link mt-6 inline-block">How VIP works →</Link>
      </Section>

      {!member && <CtaBand title="Join in a few minutes" lead="Create your account now and complete your application when you are ready."><Link href="/register" className="btn-secondary !bg-chalk !text-hide px-6 py-3">Become a member</Link></CtaBand>}
    </PublicShell>
  );
}
