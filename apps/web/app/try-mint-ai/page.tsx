import type { Metadata } from 'next';
import { LandingNavigation } from '../components/landing/LandingNavigation';
import { Footer2025 } from '../components/landing/Footer2025';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { TryMintAIClient } from './components/TryMintAIClient';

export const metadata: Metadata = {
  title: 'Try Mint AI - Free Property Photo Check | Mintenance',
  description:
    'Check selected photos for visible signs and prepare for an in-person property inspection.',
  keywords:
    'mint ai, ai damage assessment, property damage ai, building surveyor ai, free assessment, property inspection ai',
  openGraph: {
    title: 'Try Mint AI - Free Property Photo Check | Mintenance',
    description:
      'Check selected photos for visible signs and prepare for an in-person property inspection.',
    type: 'website',
    images: [
      {
        url: '/opengraph-image',
        width: 1200,
        height: 630,
        alt: 'Mint AI - Property Photo Check',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Try Mint AI | Free Property Photo Check',
    description:
      'Check selected photos for visible signs and prepare for an in-person property inspection.',
  },
};

export default function TryMintAIPage() {
  return (
    <ErrorBoundary componentName='TryMintAIPage'>
      <div className='min-h-screen bg-gray-50'>
        <LandingNavigation />
        <main id='main-content' tabIndex={-1}>
          <TryMintAIClient />
        </main>
        <Footer2025 />
      </div>
    </ErrorBoundary>
  );
}
