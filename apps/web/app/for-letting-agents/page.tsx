import type { Metadata } from 'next';
import { TRIAL_OFFER } from '@/components/checkout/TrialTerms';
import { PropertyHero } from '@/components/marketing/PropertyHero';
import {
  Closing,
  PhotoStory,
  Questions,
} from '@/components/marketing/Sections';
import { RepairJourney } from '@/components/marketing/RepairJourney';
import { LandingNavigation } from '@/components/landing/landing-navigation';
import { Footer2025 } from '@/app/components/landing/Footer2025';
import {
  AGENCY_DEMO_PATH,
  AGENCY_REGISTRATION_PATH,
  MINTENANCE_PUBLIC_ORIGIN,
  publicShareCard,
} from '@/lib/marketing/public-journey';

const title = 'For letting agents | Mintenance';
const description =
  'Follow a repair from the tenant’s first report through assignment, completion and the property record.';
const url = `${MINTENANCE_PUBLIC_ORIGIN}/for-letting-agents`;
const shareImage = publicShareCard(
  'letting-agents',
  'Repair tracking for letting agents. The Mintenance property portfolio.'
);
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: url },
  openGraph: { type: 'website', title, description, url, images: [shareImage] },
  twitter: { card: 'summary_large_image', images: [shareImage] },
};

export default function LettingAgentsPage() {
  return (
    <div data-theme='mint-editorial'>
      <LandingNavigation />
      <main id='main-content'>
        <PropertyHero
          story={{
            photo: 'agency',
            eyebrow: 'For letting agents',
            title: 'Every property,',
            accent: 'in one place.',
            description:
              'Give tenants a simple way to report repairs. See who’s handling each issue and what needs attention next across your portfolio.',
            primary: { href: AGENCY_DEMO_PATH, label: 'Request a demo' },
            secondary: {
              href: AGENCY_REGISTRATION_PATH,
              label: 'Sign up with an invitation',
            },
          }}
        />
        <RepairJourney agency />
        <PhotoStory
          photo='visit'
          eyebrow='A day in the office'
          title='When a tenant calls back, you have the answer.'
          description='A leaking radiator starts with a tenant’s photo. Your team turns it into a job, follows the visit and keeps the contractor’s evidence with the address. Anyone picking up the case can see what happened.'
          primary={{ href: AGENCY_DEMO_PATH, label: 'Request a walkthrough' }}
        />
        <Questions
          items={[
            {
              q: 'How do I get started?',
              a: 'Use your invited work email, agency name and portfolio size. Verify your email, choose the Agency plan and link your first property. Your team joins the workspace under one subscription. If you haven’t been invited, request a demo.',
            },
            { q: 'Can I try the Agency plan?', a: TRIAL_OFFER },
            {
              q: 'How does a tenant report an issue?',
              a: 'Share the reporting link for their property. They can describe the repair and include photos without needing access to the agency workspace.',
            },
            {
              q: 'Where can I find completed work?',
              a: 'Open the property history to find the job, its updates and the completion evidence.',
            },
            {
              q: 'What should I bring to a demo?',
              a: 'Tell us how many properties you manage and which part of your repair process you want to see. You can use an example without sharing tenant details.',
            },
          ]}
        />
        <Closing
          title='See how your team could handle its next repair.'
          primary={{ href: AGENCY_DEMO_PATH, label: 'Request a demo' }}
          secondary={{
            href: '/pricing#plan-agency',
            label: 'See agency pricing',
          }}
        />
      </main>
      <Footer2025 />
    </div>
  );
}
