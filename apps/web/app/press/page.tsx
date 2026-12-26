import { PageHead } from '@/components/marketing/Sections';
import { Metadata } from 'next';
import Link from 'next/link';
import { LandingNavigation } from '../components/landing/LandingNavigation';
import { Footer2025 } from '../components/landing/Footer2025';
import { ErrorBoundary } from '@/components/ErrorBoundary';

export const metadata: Metadata = {
  title: 'Press | Mintenance',
  description:
    'Learn about the Mintenance invitation-only beta, request a media kit or contact the team for an interview.',
};

export default function PressPage() {
  return (
    <ErrorBoundary componentName='PressPage'>
      <div>
        <LandingNavigation />
        <main
          id='main-content'
          tabIndex={-1}
          className='min-h-screen bg-[#f3f7f4]'
        >
          <PageHead
            title='About Mintenance.'
            eyebrow='Press and media'
            description='Find company information and contacts for media enquiries.'
            photo='street'
          />
          <div className='max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16'>
            <div className='grid md:grid-cols-2 gap-8 mb-8'>
              <div className='bg-white rounded-3xl border border-[#d8e2da] shadow-sm p-6 sm:p-8'>
                <h2 className='text-2xl font-semibold text-gray-900 mb-4'>
                  Media Kit
                </h2>
                <p className='text-gray-600 mb-6'>
                  Download our logo, brand guidelines, and high-resolution
                  images for your articles.
                </p>
                <Link
                  href='/contact?subject=Media+Kit+Request'
                  className='inline-block px-6 py-2 bg-[#2f6f5f] text-white rounded-full hover:bg-teal-700 transition-colors'
                >
                  Request Media Kit
                </Link>
              </div>

              <div className='bg-white rounded-3xl border border-[#d8e2da] shadow-sm p-6 sm:p-8'>
                <h2 className='text-2xl font-semibold text-gray-900 mb-4'>
                  Press enquiries
                </h2>
                <p className='text-gray-600 mb-6'>
                  Have a question or want to schedule an interview? Get in touch
                  with our press team.
                </p>
                <Link
                  href='/contact?subject=Press+Enquiry'
                  className='inline-block px-6 py-2 bg-[#2f6f5f] text-white rounded-full hover:bg-teal-700 transition-colors'
                >
                  Contact Press Team
                </Link>
              </div>
            </div>

            <div className='bg-white rounded-3xl border border-[#d8e2da] shadow-sm p-6 sm:p-8'>
              <h2 className='text-2xl font-semibold text-gray-900 mb-6'>
                What Mintenance does
              </h2>
              <div className='space-y-4 text-gray-600'>
                <p>
                  Mintenance is in an invitation-only beta. Homeowners, letting
                  agents and contractors can use the platform to report repairs,
                  compare quotes and track work through to completion.
                </p>
                <p>
                  Mint AI can help people describe an issue from photos. This
                  step is optional. Customers choose their contractor and agree
                  the scope and price directly with them.
                </p>
                <Link
                  className='inline-block font-semibold text-[#2f6f5f] underline'
                  href='/how-it-works'
                >
                  See how a repair works
                </Link>
              </div>
            </div>
          </div>
        </main>
        <Footer2025 />
      </div>
    </ErrorBoundary>
  );
}
