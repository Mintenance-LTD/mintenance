import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Shield,
  Lock,
  Eye,
  Database,
  ClipboardCheck,
  ArrowRight,
} from 'lucide-react';
import { LandingNavigation } from '@/app/components/landing/LandingNavigation';
import { Footer2025 } from '@/app/components/landing/Footer2025';

export const metadata: Metadata = {
  title: 'Trust & Security | Mintenance',
  description:
    'Review quotes, control property access and find help with your Mintenance account.',
};

const PILLARS = [
  {
    icon: ClipboardCheck,
    title: 'Before work starts',
    body: 'Check the scope, price and dates on your quote. Keep any agreed changes with the job so both sides have a record.',
  },
  {
    icon: Eye,
    title: 'When the work is done',
    body: 'Compare the job photos with what you agreed. Open the job to raise a concern or review the work before approving it.',
  },
  {
    icon: Lock,
    title: 'Payment status',
    body: 'Open Payments to check what’s held and what’s been released. Review the terms and any automatic approval deadline shown for your job.',
  },
  {
    icon: Database,
    title: 'Property access',
    body: 'Use People and access on the property to review who can see shared records. Update access when a tenant or team member leaves.',
  },
];

export default function TrustPage() {
  return (
    <div className='min-h-screen bg-white'>
      <LandingNavigation />

      <main>
        <section className='pt-20 pb-12 bg-gradient-to-b from-white to-gray-50'>
          <div className='max-w-4xl mx-auto px-6'>
            <div className='inline-flex items-center gap-2 bg-teal-50 text-teal-700 text-xs font-bold uppercase tracking-widest px-4 py-1.5 rounded-full mb-5'>
              <Shield className='w-3.5 h-3.5' />
              Trust &amp; Security
            </div>
            <h1 className='text-4xl sm:text-5xl font-bold text-gray-900 mb-5'>
              Stay in control of your property and your payments.
            </h1>
            <p className='text-lg text-gray-600 max-w-2xl'>
              Keep quotes, photos and payment records together. Here’s what to
              check at each step.
            </p>
          </div>
        </section>

        <section className='py-16 bg-gray-50 border-t border-gray-200'>
          <div className='max-w-5xl mx-auto px-6'>
            <h2 className='text-3xl font-bold text-gray-900 mb-10'>
              From quote to completion
            </h2>
            <div className='grid md:grid-cols-2 gap-5'>
              {PILLARS.map((p) => {
                const Icon = p.icon;
                return (
                  <div
                    key={p.title}
                    className='rounded-2xl border border-gray-200 bg-white p-6'
                  >
                    <div className='inline-flex items-center justify-center w-11 h-11 rounded-xl bg-teal-100 text-teal-600 mb-3'>
                      <Icon className='w-5 h-5' />
                    </div>
                    <h3 className='font-semibold text-gray-900 mb-1'>
                      {p.title}
                    </h3>
                    <p className='text-sm text-gray-600 leading-relaxed'>
                      {p.body}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className='py-12 px-6 max-w-5xl mx-auto'>
          <h2 className='text-2xl font-bold mb-3'>
            Need help with a job or a payment?
          </h2>
          <p className='text-gray-700 mb-4'>
            Sign in to open a private support request and follow up on replies.
            Leave passwords and full card details out of your message.
          </p>
          <Link
            href='/account/help'
            className='inline-flex items-center gap-2 rounded-xl bg-teal-800 text-white font-semibold py-3 px-5'
          >
            Get account help <ArrowRight aria-hidden size={16} />
          </Link>
        </section>
        <section className='py-16 bg-gray-900'>
          <div className='max-w-4xl mx-auto px-6 text-center'>
            <h2 className='text-3xl font-bold text-white mb-3'>
              Questions about how we handle your data?
            </h2>
            <p className='text-gray-300 mb-6'>
              Drop us a note at{' '}
              <a
                href='mailto:security@mintenance.co.uk'
                className='text-teal-300 underline'
              >
                security@mintenance.co.uk
              </a>{' '}
              or review our full privacy policy.
            </p>
            <Link
              href='/privacy'
              className='inline-flex items-center gap-2 bg-white text-gray-900 px-6 py-3 rounded-xl font-semibold hover:bg-gray-100 transition-colors'
            >
              Read our privacy policy
              <ArrowRight className='w-4 h-4' />
            </Link>
          </div>
        </section>
      </main>
      <Footer2025 />
    </div>
  );
}
