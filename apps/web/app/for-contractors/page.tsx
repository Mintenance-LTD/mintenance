import type { Metadata } from 'next';
import {
  CONTRACTOR_PLAN_FEES,
  MINTENANCE_PUBLIC_ORIGIN,
  publicShareCard,
} from '@/lib/marketing/public-journey';
import {
  MapPin,
  BarChart3,
  Briefcase,
  Calendar,
  Shield,
  Award,
  PoundSterling,
  FileText,
} from 'lucide-react';
import {
  MarketingFeaturePage,
  type MarketingFeature,
} from '@/components/marketing/MarketingFeaturePage';

const canonical = `${MINTENANCE_PUBLIC_ORIGIN}/for-contractors`;
const shareImage = publicShareCard(
  'tradespeople',
  'From quote to paid work. The Mintenance contractor quote workspace.'
);
export const metadata: Metadata = {
  title: 'For Contractors - Grow Your Trade Business | Mintenance',
  description:
    'Join the Mintenance tradesperson network. Get matched with homeowners, manage jobs, track finances, and get paid securely through escrow.',
  keywords:
    'contractor platform, tradesperson jobs, find work UK, secure payments, escrow, property maintenance jobs',
  alternates: { canonical },
  openGraph: {
    title: 'For Contractors - Grow Your Trade Business | Mintenance',
    description:
      'Join the Mintenance tradesperson network. Get matched with homeowners, manage jobs, and get paid securely through escrow.',
    type: 'website',
    url: canonical,
    images: [shareImage],
  },
  twitter: { card: 'summary_large_image', images: [shareImage] },
};

const FEATURES: MarketingFeature[] = [
  {
    icon: MapPin,
    title: 'Find local jobs',
    description:
      'Set your service area, check the scope and decide whether to quote. Available work varies by location and trade.',
    screenshot: '/media/landing/contractor-discover.webp',
    screenshotAlt: 'Current web Discover page with distance and budget filters',
    mobileScreenshot: '/media/landing/mobile-contractor-map.webp',
    mobileAlt:
      'Current mobile job map with fictional locations and a demo Quick Bid card',
  },
  {
    icon: BarChart3,
    title: 'Follow the money',
    description:
      'Review revenue and pending payouts. Log materials, fuel and other costs against your business.',
    screenshot: '/media/landing/contractor-finance.webp',
    screenshotAlt:
      'Current contractor finance overview with fictional revenue and payout figures',
  },
  {
    icon: Briefcase,
    title: 'Quote and invoice',
    description:
      'Create an itemised quote and keep client details, invoices and project paperwork together.',
    screenshot: '/media/landing/contractor-quotes.webp',
    screenshotAlt:
      'Current contractor quotes workspace with fictional amounts and customer records',
    mobileScreenshot: '/media/landing/mobile-contractor-business.webp',
    mobileAlt:
      'Mobile Business Hub with Finance, Invoices, Quotes, Clients, Expenses, Payouts tiles',
  },
  {
    icon: Calendar,
    title: 'Plan your week',
    description:
      'Move between bids, contracts and active jobs. Check upcoming visits and see what each client needs next.',
    mobileScreenshot: '/media/landing/mobile-contractor-jobs.webp',
    mobileAlt:
      'Current mobile job workspace with bids, contracts and active-job tabs',
    screenshot: '/media/landing/contractor-jobs.webp',
    screenshotAlt:
      'Current contractor job list with fictional customers and status badges',
  },
  {
    icon: Shield,
    title: 'Document completed work',
    description:
      'Add progress photos, submit completion evidence for review and follow the payment status.',
    screenshot: '/media/landing/contractor-finance.webp',
    screenshotAlt:
      'Current finance overview showing demo revenue and pending payouts',
    mobileScreenshot: '/media/landing/mobile-contractor-home.webp',
    mobileAlt:
      'Mobile contractor dashboard with Active Portfolio, earnings, and rating stats',
  },
];

export default function ForContractorsPage() {
  return (
    <MarketingFeaturePage
      audience='contractor'
      hero={{
        photo: 'trade',
        eyebrow: 'For contractors',
        title: 'Local jobs.',
        accent: 'Your business.',
        description:
          'Find work in your area, quote on your terms and keep visits, expenses and invoices in one place.',
        primary: {
          href: '/register?role=contractor',
          label: 'Join as a contractor',
        },
        secondary: { href: '#demo-local-work', label: 'Watch demo' },
      }}
      featuresHeading='From the first quote to the final invoice.'
      features={FEATURES}
      trust={[
        {
          icon: Award,
          title: 'Build your profile',
          description:
            'Submit your business details, licences and insurance for review before bidding. Add examples of past work to help customers choose.',
        },
        {
          icon: PoundSterling,
          title: 'No per-lead fees',
          description: 'Basic has no monthly charge. ' + CONTRACTOR_PLAN_FEES,
        },
        {
          icon: FileText,
          title: 'Check the agreement',
          description:
            'Confirm the price, scope and funding before you start. Submit evidence when you finish so your customer can review the work.',
        },
      ]}
      closing='Ready to quote for local work?'
    />
  );
}
