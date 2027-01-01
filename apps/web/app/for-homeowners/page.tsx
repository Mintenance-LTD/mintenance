import type { Metadata } from 'next';
import {
  MINTENANCE_PUBLIC_ORIGIN,
  PAYMENT_RELEASE_TIMING,
  publicShareCard,
} from '@/lib/marketing/public-journey';
import {
  Search,
  Sparkles,
  CheckCircle,
  Eye,
  Shield,
  Camera,
  FileSignature,
} from 'lucide-react';
import {
  MarketingFeaturePage,
  type MarketingFeature,
} from '@/components/marketing/MarketingFeaturePage';

const canonical = `${MINTENANCE_PUBLIC_ORIGIN}/for-homeowners`;
const shareImage = publicShareCard(
  'homeowners',
  'See every repair through. A Mintenance homeowner property dashboard.'
);
export const metadata: Metadata = {
  title: 'For Homeowners - Your Property, Protected | Mintenance',
  description:
    'Explore the homeowner demo. Organise properties and visits, post maintenance jobs and compare contractor proposals with Mintenance.',
  keywords:
    'homeowner maintenance, property repair, find contractor UK, job payments, AI building assessment, local tradespeople',
  alternates: { canonical },
  openGraph: {
    title: 'For Homeowners - Your Property, Protected | Mintenance',
    description:
      'See how property records, maintenance jobs and upcoming visits fit together in Mintenance.',
    type: 'website',
    url: canonical,
    images: [shareImage],
  },
  twitter: { card: 'summary_large_image', images: [shareImage] },
};

const FEATURES: MarketingFeature[] = [
  {
    icon: Search,
    title: 'Describe a repair',
    description:
      'Choose a property, add photos and share dates that suit you. Contractors can work from the same brief.',
    screenshot: '/media/landing/homeowner-post-job.webp',
    screenshotAlt:
      'Current web job form with a fictional kitchen tap repair description',
    mobileScreenshot: '/media/landing/mobile-homeowner-post.webp',
    mobileAlt:
      'Demo job form with a dripping tap, a description and a choice of urgency',
  },
  {
    icon: Sparkles,
    title: 'Get optional photo guidance',
    description:
      'Mint AI can help describe an issue and suggest an initial estimate. Confirm the scope and price with a qualified contractor.',
    screenshot: '/media/landing/mint-ai-upload.webp',
    screenshotAlt:
      'Current Mint AI photo-upload form for property damage guidance',
  },
  {
    icon: CheckCircle,
    title: 'Choose a proposal',
    description:
      'See prices, proposed dates and what each contractor has included before agreeing to the work.',
    screenshot: '/media/landing/homeowner-job-detail.webp',
    screenshotAlt:
      'Current web job record showing an accepted demo proposal and agreed scope',
    mobileScreenshot: '/media/landing/mobile-homeowner-review.webp',
    mobileAlt:
      'Mobile bid review with a fictional contractor, price and estimated duration',
  },
  {
    icon: Eye,
    title: 'Follow each job',
    description:
      'Find visits, messages and completion photos against the right address, even when several jobs are underway.',
    screenshot: '/media/landing/homeowner-jobs.webp',
    screenshotAlt:
      'Current homeowner job list with status badges and fictional property details',
    mobileScreenshot: '/media/landing/mobile-homeowner-home.webp',
    mobileAlt:
      'Mobile home screen with two example bids and an upcoming garden visit',
  },
  {
    icon: Shield,
    title: 'Review payments',
    description:
      'Check what you’ve funded, what’s been paid and what still needs approval.',
    screenshot: '/media/landing/homeowner-payments.webp',
    screenshotAlt:
      'Demo payment history showing payments, amounts awaiting release and refunds',
    mobileScreenshot: '/media/landing/mobile-agreement.webp',
    mobileAlt:
      'Signed demo agreement on a phone with the next step to fund the job',
  },
];

export default function ForHomeownersPage() {
  return (
    <MarketingFeaturePage
      audience='homeowner'
      hero={{
        photo: 'visit',
        eyebrow: 'For homeowners',
        title: 'Your home,',
        accent: 'taken care of.',
        description:
          'Describe what needs fixing, compare local quotes and keep every visit, photo and payment with the right property.',
        primary: { href: '/register?role=homeowner', label: 'Post a job free' },
        secondary: { href: '#demo-homeowner', label: 'Watch demo' },
      }}
      featuresHeading='A clear view of every repair.'
      features={FEATURES}
      trust={[
        {
          icon: FileSignature,
          title: 'The contractor',
          description:
            'Our team reviews contractor submissions before bidding. Check the qualifications, insurance and experience your job requires.',
        },
        {
          icon: Camera,
          title: 'The agreed work',
          description:
            'Get the price and scope in writing. Compare before and after photos against the agreement and flag anything that needs attention.',
        },
        {
          icon: Shield,
          title: 'Payment timing',
          description: PAYMENT_RELEASE_TIMING,
        },
      ]}
      closing='Get your first repair underway.'
    />
  );
}
