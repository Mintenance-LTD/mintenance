import type { Metadata } from 'next';
import {
  Camera,
  ClipboardCheck,
  FileSignature,
  ShieldCheck,
} from 'lucide-react';
import { PasswordRecoveryRedirect } from './components/PasswordRecoveryRedirect';
import { Footer2025 } from './components/landing/Footer2025';
import { LandingNavigation } from '@/components/landing/landing-navigation';
import { PropertyHero } from '@/components/marketing/PropertyHero';
import { AudienceLinks } from '@/components/marketing/AudienceLinks';
import { Closing, PhotoStory, Steps } from '@/components/marketing/Sections';
import { FAQSection } from '@/components/landing/faq-section';
import { ProductDemos } from '@/components/marketing/ProductDemos';
import {
  AGENCY_DEMO_PATH,
  MINTENANCE_PUBLIC_ORIGIN,
  publicShareCard,
} from '@/lib/marketing/public-journey';

const title = 'Mintenance | Property management and local contractors';
const description =
  'Manage property repairs, compare quotes and track work from tenant reports to payment. Built for UK homeowners, letting agents and contractors.';
const images = [
  publicShareCard('home', 'A Mintenance job from quote to payment'),
];
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: MINTENANCE_PUBLIC_ORIGIN },
  openGraph: {
    type: 'website',
    locale: 'en_GB',
    url: MINTENANCE_PUBLIC_ORIGIN,
    siteName: 'Mintenance',
    title,
    description,
    images,
  },
  twitter: {
    card: 'summary_large_image',
    site: '@mintenance',
    title,
    description,
    images,
  },
};

export default function LandingPage() {
  return (
    <div data-theme='mint-editorial'>
      <PasswordRecoveryRedirect />
      <LandingNavigation />
      <main id='main-content'>
        <PropertyHero />
        <AudienceLinks />
        <Steps
          mint
          eyebrow='How it works'
          title='One repair, from start to finish.'
          items={[
            {
              icon: Camera,
              title: 'Report a problem',
              description:
                'Add the address, a description and photos. Tenants can use a private reporting link.',
            },
            {
              icon: ClipboardCheck,
              title: 'Compare quotes',
              description:
                'See what local contractors propose, check their profiles and choose who to hire.',
            },
            {
              icon: FileSignature,
              title: 'Agree the work',
              description:
                'Record the price, dates and scope in a signed agreement. Fund the job before work begins.',
            },
            {
              icon: ShieldCheck,
              title: 'Review the result',
              description:
                'Check the completion photos and raise any concerns before approving the work.',
            },
          ]}
          more={{
            href: '/how-it-works',
            label: 'See how payments and approvals work',
          }}
        />
        <PhotoStory
          photo='agency'
          eyebrow='For letting agents'
          title='Know what needs attention at every address.'
          description='See tenant reports in one queue. Give each repair an owner, track the contractor’s visit and pull up the history when a landlord calls.'
          primary={{
            href: '/for-letting-agents',
            label: 'Explore agency tools',
          }}
          secondary={{ label: 'Book a demo', href: AGENCY_DEMO_PATH }}
        />
        <ProductDemos />
        <PhotoStory
          photo='trade'
          eyebrow='For contractors'
          title='More time on the tools. Less time chasing paperwork.'
          description='Find jobs in your area, prepare a quote and keep your client records, costs and invoices together. Start on Basic with no per-lead fees. Platform fees apply.'
          primary={{
            href: '/for-contractors',
            label: 'Explore contractor tools',
          }}
          secondary={{
            href: '/pricing?audience=contractor#plans',
            label: 'See fees',
          }}
        />
        <FAQSection />
        <Closing
          title='What needs fixing?'
          description='Already invited to the beta? Create a free account with your invited email to post your first job.'
          primary={{ href: '/register?role=homeowner', label: 'Post a job' }}
          secondary={{
            href: '/register?role=contractor',
            label: 'Join as a contractor',
          }}
        />
      </main>
      <Footer2025 />
    </div>
  );
}
