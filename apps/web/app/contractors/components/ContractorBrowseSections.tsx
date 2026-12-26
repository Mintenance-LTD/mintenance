'use client';

import Link from 'next/link';
import {
  Search,
  Shield,
  BadgeCheck,
  Users,
  FileCheck,
  Sparkles,
  TrendingUp,
  CheckCircle2,
} from 'lucide-react';

export function EmptyState({ onClearFilters }: { onClearFilters: () => void }) {
  return (
    <div className='bg-white rounded-2xl border border-gray-200 p-12 text-center'>
      <div className='w-20 h-20 bg-gradient-to-br from-teal-100 to-emerald-100 rounded-full flex items-center justify-center mx-auto mb-6'>
        <Search className='w-10 h-10 text-[#2f6f5f]' />
      </div>
      <h3 className='text-2xl font-bold text-slate-900 mb-2'>
        No contractors found
      </h3>
      <p className='text-gray-600 mb-8 max-w-md mx-auto'>
        We couldn&apos;t find any contractors matching your criteria. Try
        adjusting your filters or search terms.
      </p>
      <button
        onClick={onClearFilters}
        className='px-6 py-3 bg-[#2f6f5f] text-white rounded-xl font-semibold hover:from-teal-700 hover:to-emerald-700 transition-all duration-200 shadow-md hover:shadow-lg'
      >
        Clear All Filters
      </button>
    </div>
  );
}

export function TrustSection() {
  const trustFeatures = [
    {
      icon: Shield,
      title: 'Profile review',
      description:
        'Our team reviews the business details and credentials contractors submit before they can bid.',
      color: 'text-[#2f6f5f]',
      bgColor: 'bg-teal-50',
    },
    {
      icon: BadgeCheck,
      title: 'Insurance and qualifications',
      description:
        'Ask for current proof of insurance and check the qualifications needed for your job.',
      color: 'text-blue-600',
      bgColor: 'bg-blue-50',
    },
    {
      icon: Users,
      title: 'Customer reviews',
      description:
        'Where reviews are available, read what customers say about similar work.',
      color: 'text-purple-600',
      bgColor: 'bg-purple-50',
    },
    {
      icon: FileCheck,
      title: 'Payment review',
      description:
        'Stripe processes payments. Check the work and raise any concerns before you approve completion.',
      color: 'text-emerald-600',
      bgColor: 'bg-emerald-50',
    },
  ];

  return (
    <section className='bg-gradient-to-br from-gray-50 to-gray-100 py-20'>
      <div className='max-w-7xl mx-auto px-6'>
        {/* Section Header */}
        <div className='text-center mb-16'>
          <div className='inline-flex items-center gap-2 px-4 py-2 bg-teal-100 rounded-full mb-4'>
            <Sparkles className='w-4 h-4 text-[#2f6f5f]' />
            <span className='text-sm font-semibold text-teal-700'>
              Your Safety First
            </span>
          </div>
          <h2 className='text-4xl font-bold text-slate-900 mb-4'>
            Why hire through Mintenance?
          </h2>
          <p className='text-xl text-gray-600 max-w-2xl mx-auto'>
            Compare contractor profiles, agree the work in writing and keep
            photos and messages with your job.
          </p>
        </div>

        {/* Trust Features Grid */}
        <div className='grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8'>
          {trustFeatures.map((feature, index) => {
            const Icon = feature.icon;
            return (
              <div
                key={index}
                className='bg-white rounded-2xl p-6 shadow-sm hover:shadow-xl transition-all duration-300 group'
              >
                <div
                  className={`w-14 h-14 ${feature.bgColor} rounded-2xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform duration-300`}
                >
                  <Icon className={`w-7 h-7 ${feature.color}`} />
                </div>
                <h3 className='text-lg font-bold text-slate-900 mb-2'>
                  {feature.title}
                </h3>
                <p className='text-gray-600 text-sm leading-relaxed'>
                  {feature.description}
                </p>
              </div>
            );
          })}
        </div>

        {/* Platform safeguards */}
        <div className='mt-16 bg-white rounded-2xl shadow-lg p-8'>
          <div className='grid grid-cols-2 md:grid-cols-4 gap-8'>
            <div className='text-center'>
              <div className='text-3xl font-bold bg-[#2f6f5f] bg-clip-text text-transparent mb-2'>
                Reviewed
              </div>
              <div className='text-sm text-gray-600 font-medium'>
                Manual onboarding review
              </div>
            </div>
            <div className='text-center'>
              <div className='text-3xl font-bold bg-[#2f6f5f] bg-clip-text text-transparent mb-2'>
                Agreement
              </div>
              <div className='text-sm text-gray-600 font-medium'>
                Both parties sign before funding
              </div>
            </div>
            <div className='text-center'>
              <div className='text-3xl font-bold bg-[#2f6f5f] bg-clip-text text-transparent mb-2'>
                Photos
              </div>
              <div className='text-sm text-gray-600 font-medium'>
                Compare before and after
              </div>
            </div>
            <div className='text-center'>
              <div className='text-3xl font-bold bg-[#2f6f5f] bg-clip-text text-transparent mb-2'>
                Dispute support
              </div>
              <div className='text-sm text-gray-600 font-medium'>
                If work isn’t right
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function CTASection() {
  return (
    <section className='relative overflow-hidden bg-[#203d32] py-20'>
      {/* Background Pattern */}
      <div className='absolute inset-0 opacity-10'>
        <div
          className='absolute inset-0'
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 50%, rgba(20, 184, 166, 0.3) 0%, transparent 50%), radial-gradient(circle at 80% 80%, rgba(16, 185, 129, 0.3) 0%, transparent 50%)',
          }}
        />
      </div>

      <div className='relative max-w-4xl mx-auto px-6 text-center'>
        {/* Icon */}
        <div className='w-20 h-20 bg-gradient-to-br from-teal-500 to-emerald-500 rounded-2xl flex items-center justify-center mx-auto mb-6 shadow-2xl'>
          <Sparkles className='w-10 h-10 text-white' />
        </div>

        {/* Heading */}
        <h2 className='text-4xl md:text-5xl font-bold text-white mb-6'>
          Need Help Choosing the Right Contractor?
        </h2>

        {/* Description */}
        <p className='text-xl text-gray-300 mb-10 max-w-2xl mx-auto'>
          Already invited to the beta? Sign in to post a job and compare
          proposals. The number and timing of quotes depend on local availability.
        </p>

        {/* CTA Buttons */}
        <div className='flex flex-col sm:flex-row items-center justify-center gap-4'>
          <Link
            href='/jobs/create'
            className='px-8 py-4 bg-gradient-to-r from-teal-500 to-emerald-500 text-white rounded-xl font-semibold hover:from-teal-600 hover:to-emerald-600 transition-all duration-200 shadow-2xl hover:shadow-3xl transform hover:-translate-y-1 flex items-center gap-2 group'
          >
            <span>Post Your Job Free</span>
            <TrendingUp className='w-5 h-5 group-hover:translate-x-1 transition-transform' />
          </Link>
          <Link
            href='/how-it-works'
            className='px-8 py-4 bg-white/10 backdrop-blur-sm text-white border-2 border-white/20 rounded-xl font-semibold hover:bg-white/20 transition-all duration-200'
          >
            Learn How It Works
          </Link>
        </div>

        {/* Trust Indicators */}
        <div className='mt-10 flex flex-wrap items-center justify-center gap-8 text-gray-400 text-sm'>
          <div className='flex items-center gap-2'>
            <CheckCircle2 className='w-5 h-5 text-teal-400' />
            <span>Free to post jobs</span>
          </div>
          <div className='flex items-center gap-2'>
            <CheckCircle2 className='w-5 h-5 text-teal-400' />
            <span>Compare quotes</span>
          </div>
          <div className='flex items-center gap-2'>
            <CheckCircle2 className='w-5 h-5 text-teal-400' />
            <span>Payments processed by Stripe</span>
          </div>
        </div>
      </div>
    </section>
  );
}
