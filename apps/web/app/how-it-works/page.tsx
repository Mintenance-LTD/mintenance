import type { Metadata } from 'next';
import { LandingNavigation } from '../components/landing/LandingNavigation';
import { Footer2025 } from '../components/landing/Footer2025';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { HowItWorksClient } from './components/HowItWorksClient';

export const metadata: Metadata = {
  title: 'How property repairs work | Mintenance',
  description:
    'Learn how Mintenance works. Post a job, get matched with local contractors, and hire the right professional for your home maintenance needs in one place.',
  keywords:
    'how it works, process, steps, homeowners, contractors, platform guide, getting started',
  openGraph: {
    title: 'How property repairs work | Mintenance',
    description:
      'Post a job, get matched with local contractors, and hire the right professional for your home maintenance needs.',
    type: 'website',
    images: [
      {
        url: '/opengraph-image',
        width: 1200,
        height: 630,
        alt: 'How Mintenance Works',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'How It Works | Mintenance',
    description:
      'A practical guide to connect homeowners with trusted contractors.',
  },
};

export default function HowItWorksPage() {
  return (
    <ErrorBoundary componentName='HowItWorksPage'>
      <div>
        <LandingNavigation />
        <main id='main-content' tabIndex={-1}>
          <HowItWorksClient />
        </main>
        <Footer2025 />
      </div>
    </ErrorBoundary>
  );
}
