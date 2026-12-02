'use client';
import Link from 'next/link';
import { PublicShell } from '@/components/shell';
import { InquiryForm, PageHero } from '@/components/marketing';
import { useAuth } from '@/lib/hooks';

export default function ContactPage() {
  const { me } = useAuth();
  const supportHref = me?.accountType === 'member' ? '/member/support' : me ? '/support' : '/login?next=/support';
  return (
    <PublicShell>
      <PageHero eyebrow="Contact us" title="We are here to help." lead="Questions about membership, payments, partnerships or your business account — send us a message and our team will reply." />
      <section className="mx-auto grid max-w-7xl gap-8 px-4 pb-10 md:grid-cols-[1fr_1.3fr]">
        <div className="space-y-4">
          {[['Garowe', 'Main Road, Garowe, Puntland, Somalia'], ['Mogadishu', 'Maka Al Mukarama Road, Mogadishu, Somalia'], ['Nairobi', 'Westlands, Nairobi, Kenya']].map(([c, a]) => (
            <div key={c} className="card p-5"><div className="font-display font-bold">{c}</div><div className="mt-1 text-sm text-ink/70 dark:text-chalk/70">{a}</div></div>
          ))}
          <div className="card p-5">
            <div className="font-display font-bold">Already a member or partner?</div>
            <p className="mt-1 text-sm text-ink/70 dark:text-chalk/70">Open a support ticket from your account for the fastest answer — VIP members get priority.</p>
            <Link href={supportHref} className="btn-secondary mt-3">Open a support ticket</Link>
          </div>
          <p className="text-xs text-ink/55 dark:text-chalk/55">Office addresses and contact channels are placeholders until GAMBER publishes its official details.</p>
        </div>
        <InquiryForm kind="contact" topics={['General question', 'Membership', 'Payments', 'Business account', 'Privacy / my data', 'Other']} />
      </section>
    </PublicShell>
  );
}
