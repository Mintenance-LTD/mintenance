import FAQPageClient from './components/FAQPageClient';
import { LandingNavigation } from '../components/landing/LandingNavigation';
import { Footer2025 } from '../components/landing/Footer2025';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'FAQs - Frequently Asked Questions | Mintenance',
  description:
    'Find answers about hiring a contractor, pricing, job payments through Stripe, release checks and bank payouts.',
  keywords:
    'Mintenance FAQ, support, contractor verification, Stripe payments, payment release, bank payouts',
  openGraph: {
    title: 'FAQs - Frequently Asked Questions | Mintenance',
    description:
      'Get answers to your questions about posting jobs, hiring contractors, payments, safety, and platform features.',
    type: 'website',
    images: [
      {
        url: '/opengraph-image',
        width: 1200,
        height: 630,
        alt: 'Mintenance FAQs and Help',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Mintenance FAQs | Help Centre',
    description:
      'Common questions about Mintenance platform, pricing, and features.',
  },
};

export default function FAQPage() {
  return (
    <>
      <LandingNavigation />
      <main id='main-content'>
        <FAQPageClient />
      </main>
      <Footer2025 />
    </>
  );
}
