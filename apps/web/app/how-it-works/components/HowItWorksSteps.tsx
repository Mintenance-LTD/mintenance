'use client';

import {
  Search,
  FileText,
  Users,
  CheckCircle,
  Zap,
  TrendingUp,
  MessageCircle,
  CreditCard,
  Star,
} from 'lucide-react';
import { MotionDiv } from '@/components/ui/MotionDiv';
import { PAYMENT_RELEASE_TIMING } from '@/lib/marketing/public-journey';

const staggerContainer = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.15 },
  },
};

const staggerItem = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

const homeownerSteps = [
  {
    number: 1,
    title: 'Post Your Job',
    description:
      'Create a free account, then choose the property, describe the repair, and add photos and any preferred dates.',
    icon: FileText,
  },
  {
    number: 2,
    title: 'Get Matched',
    description:
      'Our AI instantly matches you with qualified contractors in your area. Review profiles, ratings, and past work.',
    icon: Users,
  },
  {
    number: 3,
    title: 'Review Bids',
    description:
      'Receive competitive quotes from multiple contractors. Compare pricing, timelines, and expertise.',
    icon: Search,
  },
  {
    number: 4,
    title: 'Sign the agreement and fund the job',
    description:
      'Agree the scope and price with your contractor. Once you have both signed, fund the job through Stripe before work starts.',
    icon: CreditCard,
  },
  {
    number: 5,
    title: 'Track Progress',
    description:
      'Check the photos and work against the agreement. Raise any concerns through the job before the review deadline.',
    icon: TrendingUp,
  },
  {
    number: 6,
    title: 'Review & Release',
    description:
      PAYMENT_RELEASE_TIMING,
    icon: Star,
  },
];

const contractorSteps = [
  {
    number: 1,
    title: 'Create Your Profile',
    description:
      'Build a professional profile showcasing your skills, certifications, and past projects with photos.',
    icon: Users,
  },
  {
    number: 2,
    title: 'Get Job Alerts',
    description:
      'Receive instant notifications for jobs matching your expertise and location. Never miss an opportunity.',
    icon: Zap,
  },
  {
    number: 3,
    title: 'Submit Quotes',
    description:
      'Review job details and submit competitive bids. Use our templates to create professional quotes quickly.',
    icon: FileText,
  },
  {
    number: 4,
    title: 'Win Work',
    description:
      'Get selected by homeowners and receive project details. Communicate directly through our platform.',
    icon: CheckCircle,
  },
  {
    number: 5,
    title: 'Complete & Update',
    description:
      'Execute the project professionally. Keep homeowners informed with progress updates and photos.',
    icon: MessageCircle,
  },
  {
    number: 6,
    title: 'Track your payment',
    description:
      'Submit evidence of the finished work for review. Track the transfer to your Stripe balance and the bank payout separately.',
    icon: CreditCard,
  },
];

interface HowItWorksStepsProps {
  activeRole: 'homeowner' | 'contractor';
}

export function HowItWorksSteps({ activeRole }: HowItWorksStepsProps) {
  const steps = activeRole === 'homeowner' ? homeownerSteps : contractorSteps;

  return (
    <MotionDiv
      key={activeRole}
      variants={staggerContainer}
      initial='hidden'
      animate='visible'
      className='space-y-12 mb-20'
    >
      {steps.map((step, index) => {
        const Icon = step.icon;
        const isEven = index % 2 === 0;

        return (
          <MotionDiv
            key={step.number}
            variants={staggerItem}
            className={`flex flex-col ${
              isEven ? 'lg:flex-row' : 'lg:flex-row-reverse'
            } items-center gap-6 lg:gap-12 rounded-3xl border border-[#d8e2da] bg-white p-6 lg:p-10`}
          >
            <div className='flex-1 text-center lg:text-left'>
              <div className='inline-flex items-center gap-3 mb-4'>
                <div
                  className='w-12 h-12 rounded-full flex items-center justify-center font-bold text-xl'
                  style={{
                    background: 'var(--me-brand)',
                    color: 'var(--me-on-brand)',
                    fontFamily: 'var(--me-font-display)',
                    fontWeight: 500,
                  }}
                >
                  {step.number}
                </div>
                <h3
                  className='text-2xl'
                  style={{
                    color: 'var(--me-ink)',
                    fontFamily: 'var(--me-font-display)',
                    fontWeight: 500,
                    letterSpacing: '-0.01em',
                  }}
                >
                  {step.title}
                </h3>
              </div>
              <p
                className='text-lg leading-relaxed'
                style={{ color: 'var(--me-ink-2)' }}
              >
                {step.description}
              </p>
            </div>

            <div className='flex-1 flex justify-center'>
              <div
                className='w-20 h-20 lg:w-40 lg:h-40 flex items-center justify-center transform hover:scale-105 transition-transform'
                style={{
                  borderRadius: 'var(--me-radius-card)',
                  background: 'var(--me-brand-soft)',
                  color: 'var(--me-brand)',
                  boxShadow: 'var(--me-shadow-pop)',
                }}
              >
                <Icon className='w-9 h-9 lg:w-16 lg:h-16' aria-hidden='true' />
              </div>
            </div>
          </MotionDiv>
        );
      })}
    </MotionDiv>
  );
}
