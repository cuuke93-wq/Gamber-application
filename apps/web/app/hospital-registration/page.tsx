'use client';
import Link from 'next/link';
import { PublicShell } from '@/components/shell';
import { Checklist, CtaBand, FeatureGrid, InquiryForm, PageHero, Section, StartBusinessRegistration, Steps } from '@/components/marketing';

export default function HospitalRegistrationPage() {
  return (
    <PublicShell>
      <PageHero eyebrow="Hospitals & clinics" title="Online booking and a calmer waiting room."
        lead="List your hospital or clinic on GAMBER. Patients book a doctor online, arrive with a digital ticket and follow a live queue — while your reception team runs everything from one screen."
        actions={<><StartBusinessRegistration kind="hospital" label="Register your hospital" /><a href="#enquire" className="btn-secondary px-6 py-3 text-base">Talk to our team</a></>} />

      <Section eyebrow="What you get" title="Built for reception desks">
        <FeatureGrid items={[
          ['🏥', 'Departments & doctors', 'Doctor profiles with specialties, consultation fees and weekly schedules.'],
          ['🗓', 'Appointment booking', 'Members book open slots. The database prevents two patients taking the same slot.'],
          ['🎫', 'Digital tickets with QR', 'Each booking carries a signed ticket. Reception checks patients in by scanning it.'],
          ['⏭', 'Queue management', 'Call next, recall, arrived, in consultation, completed and no-show — a separate queue per doctor.'],
          ['📺', 'Live TV display', 'A waiting-room screen with current and next numbers. It never shows patient names.'],
          ['📊', 'Reports', 'Appointments, attendance and no-show rates by doctor and day.'],
        ]} />
      </Section>

      <Section eyebrow="Patient privacy" title="Health information stays protected">
        <div className="card p-6 text-ink/85 dark:text-chalk/85"><Checklist items={[
          'Only staff you authorise — owner, manager, receptionist — can see appointment details, and only for your hospital.',
          'The public queue display shows ticket numbers and doctors only, never patient names.',
          'GAMBER stores booking and queue data, not clinical records. Medical care remains the responsibility of your clinicians.',
          'VIP privileges never override clinical priority. Emergency patients are always seen first.',
        ]} /></div>
      </Section>

      <Section eyebrow="How to join" title="Registration in four steps">
        <Steps items={[['Create an owner account', 'Use the email and phone of the person responsible for the facility.'], ['Submit your application', 'Facility details, location, registration number and owner identification.'], ['Upload documents', 'Registration certificate, operating licence and owner ID — stored encrypted.'], ['Get verified, then go live', 'After approval, add departments, doctors and schedules and invite your reception staff.']]} />
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="card p-6"><div className="font-display text-lg font-bold">Documents you will need</div><div className="mt-3 text-sm text-ink/80 dark:text-chalk/80"><Checklist items={['Health facility registration or licence issued by the relevant ministry or county', 'Business registration certificate', 'Owner or director ID / passport', 'Bank or mobile-money account for settlements']} /></div></div>
          <div className="card p-6"><div className="font-display text-lg font-bold">Already registered?</div><p className="mt-2 text-sm text-ink/70 dark:text-chalk/70">Sign in to track your approval status, upload missing documents and manage your doctors.</p><Link href="/login" className="btn-secondary mt-4">Sign in</Link></div>
        </div>
      </Section>

      <section id="enquire" className="mx-auto grid max-w-7xl scroll-mt-24 gap-8 px-4 py-10 md:grid-cols-[1fr_1.2fr]">
        <div><div className="label">Questions first?</div><h2 className="mt-2 font-display text-3xl font-bold">Talk to our healthcare team</h2><p className="mt-3 text-ink/70 dark:text-chalk/70">Tell us about your facility and we will walk you through setup, pricing and the reception console.</p></div>
        <InquiryForm kind="hospital" organisationLabel="Hospital or clinic name" topics={['List our hospital or clinic', 'Reception & queue demo', 'Pricing and subscriptions', 'Other']} />
      </section>

      <CtaBand title="Ready to register?" lead="It takes about 10 minutes. You can save and finish later."><StartBusinessRegistration kind="hospital" label="Register your hospital" className="btn-secondary !bg-chalk !text-hide px-6 py-3" /></CtaBand>
    </PublicShell>
  );
}
