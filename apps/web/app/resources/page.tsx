import { PageHead } from '@/components/marketing/Sections';
import Link from 'next/link';
import {
  ArrowUpRight,
  MapPinned,
  BriefcaseBusiness,
  BadgeCheck,
  Wallet,
  FileSignature,
  ClipboardCheck,
} from 'lucide-react';
import { LandingNavigation } from '../components/landing/LandingNavigation';
import { Footer2025 } from '../components/landing/Footer2025';
export const metadata = {
  title: 'Resources for tradespeople | Mintenance',
  description:
    'Guidance for getting verified, understanding fees and delivering a job on Mintenance.',
};
const icons = [
  MapPinned,
  BriefcaseBusiness,
  BadgeCheck,
  Wallet,
  FileSignature,
  ClipboardCheck,
];
const resources = [
  [
    'Watch the job-map demo',
    'See service areas, the map and how a proposal comes together.',
    '/for-contractors#demo-local-work',
  ],
  [
    'Explore your Business hub',
    'Take a short tour of business tools, expenses and documents.',
    '/for-contractors#demo-business',
  ],
  [
    'Get ready to work',
    'Understand business verification and the information to prepare.',
    '/verification',
  ],
  [
    'Understand your fees',
    'Review the available plans and pricing before choosing.',
    '/pricing?audience=contractor#plans',
  ],
  [
    'Write a clear proposal',
    'See the details homeowners consider when comparing bids.',
    '/blog/compare-bids',
  ],
  [
    'Finish with confidence',
    'Understand the completion review and payment stages.',
    '/blog/review-completed-work',
  ],
];
export default function Resources() {
  return (
    <>
      <LandingNavigation />
      <main id='main-content' className='bg-white text-[#1b342b]'>
        <PageHead
          photo='trade'
          eyebrow='Contractor resources'
          title='From your first quote to handover.'
          description='Learn how to prepare a profile, price a job and keep the paperwork together.'
        />
        <div className='max-w-6xl mx-auto px-6 py-16'>
          <div className='grid sm:grid-cols-2 gap-6'>
            {resources.map(([title, text, href], i) => {
              const Icon = icons[i];
              return (
                <Link
                  key={href}
                  href={href}
                  className='rounded-3xl border border-[#d7e4dc] bg-white p-8 hover:shadow-md hover:border-[#629c80] transition'
                >
                  <div className='flex justify-between mb-8 text-[#23634f]'>
                    <Icon size={32} aria-hidden />
                    <ArrowUpRight aria-hidden />
                  </div>
                  <h2 className='text-2xl font-semibold'>{title}</h2>
                  <p className='mt-4 text-[#53675d]'>{text}</p>
                </Link>
              );
            })}
          </div>
          <p className='mt-10 text-[#53675d]'>
            Have a specific question?{' '}
            <Link
              className='underline font-semibold text-[#286858]'
              href='/contact'
            >
              Contact support
            </Link>
            .
          </p>
        </div>
      </main>
      <Footer2025 />
    </>
  );
}
