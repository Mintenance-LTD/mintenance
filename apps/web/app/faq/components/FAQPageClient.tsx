'use client';

import { useState, useEffect } from 'react';

import { PageHead } from '@/components/marketing/Sections';
import { TRIAL_OFFER } from '@/components/checkout/TrialTerms';
import Link from 'next/link';
import {
  JOB_PAYMENT_PROCESS,
  JOB_PAYMENT_REVIEW,
} from '@/lib/marketing/job-payment-copy';
import {
  CONTRACTOR_PLAN_FEES,
  PAYMENT_METHODS,
  PAYMENT_RELEASE_TIMING,
} from '@/lib/marketing/public-journey';
import {
  Search,
  HelpCircle,
  CreditCard,
  Users,
  FileText,
  Shield,
  MessageCircle,
} from 'lucide-react';
import { MotionButton, MotionDiv } from '@/components/ui/MotionDiv';
import { AccordionItem } from '@/components/ui/AccordionItem';

// Animation variants
const fadeIn = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

const staggerContainer = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.1 },
  },
};

const staggerItem = {
  hidden: { opacity: 0, x: -20 },
  visible: { opacity: 1, x: 0 },
};

interface FAQ {
  id: string;
  question: string;
  answer: string;
  category: string;
}

export default function FAQPageClient({
  embedded = false,
}: { embedded?: boolean } = {}) {
  const [searchQuery, setSearchQuery] = useState('');
  useEffect(() => {
    setSearchQuery(new URLSearchParams(window.location.search).get('q') ?? '');
  }, []);

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const supportHref = embedded ? '#support-cases' : '/contact';

  const categories = [
    {
      id: 'all',
      label: 'All Questions',
      icon: HelpCircle,
      color: 'var(--me-ink-3)',
    },
    {
      id: 'getting-started',
      label: 'Getting Started',
      icon: Users,
      color: 'var(--me-info-fg)',
    },
    {
      id: 'payments',
      label: 'Payments & Billing',
      icon: CreditCard,
      color: 'var(--me-ok-fg)',
    },
    {
      id: 'jobs',
      label: 'Jobs & Projects',
      icon: FileText,
      color: 'var(--me-brand-2)',
    },
    {
      id: 'safety',
      label: 'Safety & Trust',
      icon: Shield,
      color: 'var(--me-err-fg)',
    },
    {
      id: 'support',
      label: 'Support',
      icon: MessageCircle,
      color: 'var(--me-brand)',
    },
  ];

  const faqs: FAQ[] = [
    // Getting Started
    {
      id: '1',
      question: 'How do I create an account?',
      answer:
        'Beta access is by invitation. Select “Get started” and choose “Hire trades” or “Work on jobs”. Register with the email address on your invitation and verify it. Contractors also provide business details, qualifications and insurance information for review.',
      category: 'getting-started',
    },
    {
      id: '2',
      question: 'What information do I need to provide as a contractor?',
      answer:
        'During onboarding we collect: business name, phone number, years of experience, a short bio, the trades you cover, any licence/registration numbers (e.g. Gas Safe, NICEIC), your insurance provider, the area you cover, and payout details (via Stripe Connect). After approval you can add certifications, insurance documents, and portfolio photos from your contractor profile to strengthen the trust signal homeowners see.',
      category: 'getting-started',
    },
    {
      id: '3',
      question: 'How long does contractor approval take?',
      answer:
        "Our admin team reviews new contractor submissions; timing depends on the information needed and review workload. The review covers the business details, declared credentials, and insurance information collected at signup. You'll receive an email once the review is complete and you can start bidding on jobs.",
      category: 'getting-started',
    },

    // Payments
    {
      id: 'subscription-trial',
      question: 'When will I pay for my first subscription?',
      answer:
        TRIAL_OFFER +
        ' Cancel in subscription settings before the first payment. Changing plans does not restart the trial.',
      category: 'payments',
    },
    {
      id: '4',
      question: 'How do job payments work? Is my money in escrow?',
      answer: `Both parties sign the agreement, then the homeowner funds the job before work starts. ${JOB_PAYMENT_PROCESS} ${JOB_PAYMENT_REVIEW}`,
      category: 'payments',
    },
    {
      id: '5',
      question: 'What payment methods do you accept?',
      answer: PAYMENT_METHODS,
      category: 'payments',
    },
    {
      id: '6',
      question: 'What are your service fees?',
      answer: `Homeowners can post jobs free after creating an account. Contractors can start free on Basic. Paid plans are optional, and there are no per-lead fees. ${CONTRACTOR_PLAN_FEES}`,
      category: 'payments',
    },
    {
      id: '7',
      question: 'How long does it take to receive payment as a contractor?',
      answer: PAYMENT_RELEASE_TIMING,
      category: 'payments',
    },
    {
      id: '8',
      question: "Can I get a refund if I'm not satisfied?",
      answer:
        'If the work does not match the agreement, raise a dispute before approving completion. Include the agreement, photos and messages. Support can explain the current payment status and review your refund request with both parties.',
      category: 'payments',
    },

    // Jobs
    {
      id: '9',
      question: 'How do I post a job as a homeowner?',
      answer:
        'Create a free homeowner account, then choose Post a job. Select your property, describe the work, add at least one photo and include any preferred dates.',
      category: 'jobs',
    },
    {
      id: '10',
      question: 'How many bids will I receive?',
      answer:
        'Bid numbers and response times depend on local contractor availability. Include a clear description and photos so contractors can decide whether to quote.',
      category: 'jobs',
    },
    {
      id: '11',
      question: 'Can I edit or cancel a job posting?',
      answer:
        'Yes, you can edit job details anytime before accepting a bid. To cancel a job, go to your dashboard, select the job, and click "Cancel Job". If you\'ve already accepted a bid, you\'ll need to discuss cancellation with your contractor.',
      category: 'jobs',
    },
    {
      id: '12',
      question: 'How do I choose a contractor?',
      answer:
        'Compare proposals, profiles and reviews. Check the qualifications and insurance your job requires, then agree the scope, price and dates with your chosen contractor. Mint AI can help you describe the repair from photos. You decide who to hire.',
      category: 'jobs',
    },
    {
      id: '13',
      question: 'What happens after I accept a bid?',
      answer:
        'Accepting a bid opens messaging and contract preparation. Once both parties have signed, the homeowner pays for the job through Stripe. Check the funding status and agree visit times before work begins.',
      category: 'jobs',
    },

    // Safety
    {
      id: '14',
      question: 'How are contractors checked before they can bid?',
      answer:
        'Our team manually reviews the business details, credentials and insurance information contractors submit before they can bid. Ask for up-to-date proof of insurance and check any registrations required for your job with the relevant trade body.',
      category: 'safety',
    },
    {
      id: '15',
      question: 'How do I report a safety concern?',
      answer:
        'If someone is in immediate danger, call 999. For an urgent repair in a rented home, use your landlord or letting agent’s emergency contact. For a concern about a Mintenance job, report it on the job or contact support.',
      category: 'safety',
    },
    {
      id: '16',
      question: "What if a contractor doesn't show up?",
      answer:
        'Keep any messages about the visit and check the current payment status. Contact support to discuss rescheduling, cancellation or a refund.',
      category: 'safety',
    },
    {
      id: '17',
      question: 'How do reviews and ratings work?',
      answer:
        "After job completion, both homeowners and contractors can leave reviews on each other. Ratings cover quality, communication, timeliness, and professionalism (1-5 stars). Reviews are tied to a real completed job on the platform and can't be deleted by the other party, so feedback stays authentic.",
      category: 'safety',
    },

    // Support
    {
      id: '18',
      question: 'How can I contact customer support?',
      answer:
        'Use the contact form or email support@mintenance.co.uk. If your question is about a job, include its reference and a short description of the issue.',
      category: 'support',
    },
    {
      id: '19',
      question: 'What if I have a dispute with a contractor/homeowner?',
      answer:
        'Raise a dispute on the job as soon as possible. Include photos, messages and the signed agreement so support can review what happened. Review times depend on the evidence needed from both parties.',
      category: 'support',
    },
    {
      id: '20',
      question: 'Can I change my account type from homeowner to contractor?',
      answer:
        'Contact support to discuss your account type before registering again. To bid on jobs as a contractor you will need to provide business details, credentials and insurance information for review.',
      category: 'support',
    },
  ];

  const filteredFAQs = faqs.filter((faq) => {
    const matchesSearch =
      searchQuery === '' ||
      faq.question.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
      faq.answer.toLowerCase().includes(searchQuery.trim().toLowerCase());

    const matchesCategory =
      selectedCategory === 'all' || faq.category === selectedCategory;

    return matchesSearch && matchesCategory;
  });

  return (
    <div
      data-theme='mint-editorial'
      className={embedded ? undefined : 'min-h-screen'}
      style={{
        background: 'var(--me-bg)',
        fontFamily: 'var(--me-font-body)',
      }}
    >
      {!embedded && (
        <PageHead
          eyebrow='FAQs'
          title='What would you like to know?'
          description='Find answers about hiring, contractor accounts, payments and reporting a problem.'
          photo='street'
        />
      )}

      <div
        className={
          embedded ? 'py-6' : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12'
        }
      >
        {/* Search */}
        <MotionDiv
          initial={false}
          animate='visible'
          variants={fadeIn}
          className='max-w-2xl mx-auto mb-12'
        >
          <div className='relative'>
            <Search
              className='absolute left-4 top-1/2 -translate-y-1/2 w-6 h-6'
              style={{ color: 'var(--me-ink-3)' }}
            />
            <input
              type='text'
              value={searchQuery}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setSearchQuery(e.target.value)
              }
              aria-label='Search frequently asked questions'
              placeholder='Search for answers...'
              className='w-full pl-14 pr-4 py-4 text-lg'
              style={{
                background: 'var(--me-surface)',
                color: 'var(--me-ink)',
                border: '2px solid var(--me-line)',
                borderRadius: 'var(--me-radius-input)',
                boxShadow: 'var(--me-shadow-card)',
              }}
            />
          </div>
        </MotionDiv>

        {/* Categories */}
        <MotionDiv
          variants={staggerContainer}
          initial={false}
          animate='visible'
          className='grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-12'
        >
          {categories.map((category) => {
            const Icon = category.icon;
            const isSelected = selectedCategory === category.id;
            return (
              <MotionButton
                key={category.id}
                variants={staggerItem}
                aria-pressed={isSelected}
                onClick={() => setSelectedCategory(category.id)}
                className='p-4 transition-all'
                style={{
                  borderRadius: 'var(--me-radius-card)',
                  border: '2px solid',
                  borderColor: isSelected
                    ? 'var(--me-brand)'
                    : 'var(--me-line)',
                  background: isSelected
                    ? 'var(--me-brand)'
                    : 'var(--me-surface)',
                  color: isSelected ? 'var(--me-on-brand)' : 'var(--me-ink-2)',
                  boxShadow: isSelected ? 'var(--me-shadow-card)' : undefined,
                }}
              >
                <Icon
                  className='w-8 h-8 mx-auto mb-2'
                  style={{
                    color: isSelected ? 'var(--me-on-brand)' : category.color,
                  }}
                />
                <p className='text-sm font-medium text-center'>
                  {category.label}
                </p>
                <p className='text-xs mt-1'>
                  {
                    faqs.filter(
                      (f) => category.id === 'all' || f.category === category.id
                    ).length
                  }{' '}
                  questions
                </p>
              </MotionButton>
            );
          })}
        </MotionDiv>

        {/* FAQs */}
        <div className='max-w-4xl mx-auto'>
          {filteredFAQs.length > 0 ? (
            <div
              className='overflow-hidden'
              style={{
                background: 'var(--me-surface)',
                borderRadius: 'var(--me-radius-card)',
                border: '1px solid var(--me-line)',
                boxShadow: 'var(--me-shadow-card)',
              }}
            >
              {filteredFAQs.map((faq) => (
                <AccordionItem
                  key={faq.id}
                  title={faq.question}
                  content={
                    <p
                      style={{
                        color: 'var(--me-ink-2)',
                        lineHeight: 1.65,
                      }}
                    >
                      {faq.answer}
                      {faq.id === '15' && (
                        <span className='mt-2 flex flex-wrap gap-4'>
                          <a className='underline' href='tel:999'>
                            Call 999 in an emergency
                          </a>
                          <Link className='underline' href={supportHref}>
                            Contact Mintenance support
                          </Link>
                        </span>
                      )}
                    </p>
                  }
                  className='last:border-b-0'
                  titleClassName='px-6'
                  contentClassName='px-6'
                />
              ))}
            </div>
          ) : (
            <MotionDiv
              variants={fadeIn}
              className='text-center py-12'
              style={{
                background: 'var(--me-surface)',
                borderRadius: 'var(--me-radius-card)',
                border: '1px solid var(--me-line)',
                boxShadow: 'var(--me-shadow-card)',
              }}
            >
              <HelpCircle
                className='w-16 h-16 mx-auto mb-4'
                style={{ color: 'var(--me-ink-4)' }}
              />
              <h3
                className='mb-2'
                style={{
                  fontFamily: 'var(--me-font-display)',
                  fontWeight: 500,
                  fontSize: 20,
                  letterSpacing: '-0.01em',
                  color: 'var(--me-ink)',
                }}
              >
                No results found
              </h3>
              <p className='mb-6' style={{ color: 'var(--me-ink-2)' }}>
                Try adjusting your search or browse different categories
              </p>
              <button
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('all');
                }}
                className='font-medium transition-colors'
                style={{
                  padding: '12px 24px',
                  background: 'var(--me-brand)',
                  color: 'var(--me-on-brand)',
                  borderRadius: 'var(--me-radius-btn)',
                  boxShadow: 'var(--me-shadow-btn)',
                }}
              >
                Reset Filters
              </button>
            </MotionDiv>
          )}
        </div>

        {!embedded && (
          <MotionDiv
            initial={false}
            animate='visible'
            variants={fadeIn}
            className='mt-16 p-12 text-center'
            style={{
              background:
                'linear-gradient(170deg, var(--me-brand-2) 0%, var(--me-brand) 100%)',
              borderRadius: 'var(--me-radius-card)',
              boxShadow: 'var(--me-shadow-pop)',
              color: 'var(--me-on-brand)',
            }}
          >
            <MessageCircle className='w-16 h-16 mx-auto mb-4' />
            <h2
              className='mb-4'
              style={{
                fontFamily: 'var(--me-font-display)',
                fontWeight: 500,
                fontSize: 'clamp(28px, 3.5vw, 36px)',
                letterSpacing: '-0.02em',
              }}
            >
              Still Need Help?
            </h2>
            <p
              className='mb-8 max-w-2xl mx-auto'
              style={{ fontSize: 20, opacity: 0.9, lineHeight: 1.55 }}
            >
              Can't find the answer you're looking for? Our support team is here
              to help.
            </p>
            <div className='flex flex-col sm:flex-row gap-4 justify-center'>
              <Link
                href='/contact'
                className='font-semibold text-lg text-center transition-colors'
                style={{
                  padding: '16px 32px',
                  background: 'var(--me-surface)',
                  color: 'var(--me-brand)',
                  borderRadius: 'var(--me-radius-btn)',
                  textDecoration: 'none',
                }}
              >
                Contact Support
              </Link>
              <Link
                href='/contact'
                className='font-semibold text-lg text-center transition-colors'
                style={{
                  padding: '16px 32px',
                  background: 'rgba(255,255,255,0.1)',
                  border: '2px solid var(--me-on-brand)',
                  color: 'var(--me-on-brand)',
                  borderRadius: 'var(--me-radius-btn)',
                  textDecoration: 'none',
                }}
              >
                Contact support
              </Link>
            </div>
          </MotionDiv>
        )}
      </div>
    </div>
  );
}
