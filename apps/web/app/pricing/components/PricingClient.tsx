'use client';
import { useTrialCheckout } from '@/components/checkout/useTrialCheckout';
import { TrialOffer } from '@/components/checkout/TrialTerms';

import styles from './plans.module.css';
import { PageHead } from '@/components/marketing/Sections';
import React, { useState } from 'react';
import Link from 'next/link';
import {
  AGENCY_DEMO_PATH,
  AGENCY_REGISTRATION_PATH,
} from '@/lib/marketing/public-journey';
import {
  logger,
  PLATFORM_FEE_RATE_BY_TIER,
  formatPlatformFeePercent,
} from '@mintenance/shared';
import { Check, X, Shield, HelpCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { MotionButton, MotionDiv } from '@/components/ui/MotionDiv';
import { useRouter } from 'next/navigation';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useCSRF } from '@/lib/hooks/useCSRF';
import {
  getHomeownerPlans,
  getContractorPlans,
  PRICING_FAQS,
} from './pricing-plans';

const staggerContainer = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.1 },
  },
};

const staggerItem = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

export function PricingClient({
  initialAudience = 'homeowner',
}: {
  initialAudience?: 'homeowner' | 'contractor';
} = {}) {
  const [isAnnual, setIsAnnual] = useState(false);
  const [userType, setUserType] = useState<'homeowner' | 'contractor'>(
    initialAudience
  );
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);

  const router = useRouter();
  const { startSubscription, trialDialog } = useTrialCheckout();
  const { user } = useCurrentUser();
  const { csrfToken } = useCSRF();

  const homeownerPlans = getHomeownerPlans(isAnnual);
  const contractorPlans = getContractorPlans(isAnnual);

  const plans = userType === 'homeowner' ? homeownerPlans : contractorPlans;

  const faqs = PRICING_FAQS;

  const handleSelectPlan = async (planId: string) => {
    if (userType === 'homeowner') {
      if (planId === 'free') {
        if (user?.role === 'homeowner') router.push('/dashboard');
        else if (user)
          toast.error(
            'Homeowner plans are only available to homeowner accounts'
          );
        else router.push('/register?role=homeowner');
        return;
      }

      if (!user) {
        router.push('/login?redirect=%2Fpricing%23plans');
        return;
      }

      if (user.role !== 'homeowner') {
        toast.error('Homeowner plans are only available to homeowner accounts');
        return;
      }

      setLoadingPlan(planId);
      try {
        const response = await startSubscription({
          method: 'POST',
          headers: {
            'x-checkout-client': 'web',
            'Content-Type': 'application/json',
            'x-csrf-token': csrfToken || '',
          },
          body: JSON.stringify({
            planType: planId, // 'premium', 'landlord', or 'agency'
            billingCycle: isAnnual ? 'yearly' : 'monthly',
          }),
        });
        if (!response) return;

        const result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || `Failed to start ${planId} checkout`);
        }

        if (result.requiresPayment) {
          if (!result.subscriptionId)
            throw new Error('Please review your subscription before retrying.');
          router.push(
            '/homeowner/subscription/checkout?ref=' +
              encodeURIComponent(result.subscriptionId)
          );
          return;
        }

        toast.success(
          `${planId.charAt(0).toUpperCase() + planId.slice(1)} plan activated.`
        );
        router.push('/homeowner/subscription?success=true');
      } catch (error) {
        logger.error('Homeowner subscription creation error:', error);
        toast.error(
          error instanceof Error
            ? error.message
            : 'Failed to create subscription'
        );
      } finally {
        setLoadingPlan(null);
      }
      return;
    }

    // For contractors - handle subscription
    if (!user) {
      if (planId === 'basic') {
        router.push('/register?role=contractor');
        return;
      }
      router.push(
        `/login?redirect=${encodeURIComponent('/pricing?audience=contractor#plans')}`
      );
      return;
    }

    // Check if user is a contractor
    if (user.role !== 'contractor') {
      toast.error('Subscriptions are only available for contractors');
      return;
    }

    // Basic is a free account tier. Changes to an existing subscription
    // belong in plan management, never the paid checkout flow.
    if (planId === 'basic') {
      router.push('/contractor/subscription');
      return;
    }

    // Create subscription for paid plans
    setLoadingPlan(planId);
    try {
      const response = await startSubscription({
        method: 'POST',
        headers: {
          'x-checkout-client': 'web',
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken || '',
        },
        body: JSON.stringify({
          planType: planId,
          billingCycle: isAnnual ? 'yearly' : 'monthly',
        }),
      });
      if (!response) return;

      const result = await response.json();

      if (response.ok) {
        if (result.requiresPayment) {
          if (!result.subscriptionId)
            throw new Error('Please review your subscription before retrying.');
          router.push(
            '/contractor/subscription/checkout?ref=' +
              encodeURIComponent(result.subscriptionId)
          );
        } else if (result.subscriptionId) {
          // Subscription activated without payment (trial or free)
          toast.success('Subscription activated! Redirecting to dashboard...');
          router.push('/contractor/dashboard-enhanced');
        } else {
          toast.error('Unexpected response from server');
        }
      } else {
        // Handle errors
        if (response.status === 401) {
          toast.error('Please log in to continue');
          router.push(
            `/login?redirect=${encodeURIComponent('/pricing?audience=contractor#plans')}`
          );
        } else if (response.status === 403) {
          toast.error('Access denied. Please verify your account.');
        } else {
          toast.error(result.error || 'Failed to create subscription');
        }
      }
    } catch (error) {
      logger.error('Subscription creation error:', error);
      toast.error('Network error. Please check your connection and try again.');
    } finally {
      setLoadingPlan(null);
    }
  };

  return (
    <div
      data-theme='mint-editorial'
      className='min-h-screen'
      style={{
        background: 'var(--me-bg)',
        fontFamily: 'var(--me-font-body)',
        color: 'var(--me-ink)',
      }}
    >
      {trialDialog}
      <PageHead
        eyebrow='Plans and pricing'
        title={
          userType === 'homeowner'
            ? 'One home or a whole portfolio.'
            : 'Choose a plan for your trade.'
        }
        description={
          userType === 'homeowner'
            ? 'Compare tools for homeowners, landlords and letting agents.'
            : 'Start on Basic with no monthly cost. Compare platform fees and business tools as you grow.'
        }
        photo={userType === 'homeowner' ? 'street' : 'trade'}
      >
        <div className={styles.switches}>
          <div role='group' aria-label='Choose plans'>
            <button
              type='button'
              aria-pressed={userType === 'homeowner'}
              onClick={() => setUserType('homeowner')}
            >
              Homeowner
            </button>
            <button
              type='button'
              aria-pressed={userType === 'contractor'}
              onClick={() => setUserType('contractor')}
            >
              Contractor
            </button>
          </div>
          <label>
            Monthly{' '}
            <button
              type='button'
              role='switch'
              aria-label='Annual billing'
              aria-checked={isAnnual}
              onClick={() => setIsAnnual(!isAnnual)}
            >
              <span />
            </button>{' '}
            Annual
          </label>
        </div>
        {user?.role === userType && (
          <Link
            className={styles.manage}
            href={'/' + userType + '/subscription'}
          >
            Manage current subscription
          </Link>
        )}
      </PageHead>
      {/* Pricing Cards */}
      <div className='max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16'>
        <MotionDiv
          key={userType}
          variants={staggerContainer}
          initial={false}
          animate='visible'
          viewport={{ once: true }}
          id='plans'
          className={`scroll-mt-24 grid grid-cols-1 ${
            plans.length === 2
              ? 'md:grid-cols-2 max-w-5xl mx-auto'
              : 'md:grid-cols-3'
          } gap-8 mb-16`}
        >
          {plans.map((plan) => {
            const Icon = plan.icon;
            return (
              <MotionDiv
                key={plan.id}
                id={`plan-${plan.id}`}
                variants={staggerItem}
                whileHover={{ y: -8 }}
                className='relative scroll-mt-28 p-8 transition-all'
                style={{
                  background: 'var(--me-surface)',
                  borderRadius: 'var(--me-radius-card)',
                  boxShadow: 'var(--me-shadow-card)',
                  border: `2px solid ${
                    plan.popular ? 'var(--me-brand)' : 'var(--me-line)'
                  }`,
                }}
              >
                {plan.popular && (
                  <div className='absolute -top-4 left-1/2 transform -translate-x-1/2'>
                    <span
                      className='px-6 py-2 rounded-full text-sm font-bold'
                      style={{
                        background:
                          'linear-gradient(170deg, var(--me-brand-2) 0%, var(--me-brand) 100%)',
                        color: 'var(--me-on-brand)',
                        boxShadow: 'var(--me-shadow-pop)',
                      }}
                    >
                      FEATURED PLAN
                    </span>
                  </div>
                )}

                <div className='text-center mb-6'>
                  <div
                    className='inline-flex p-4 mb-4'
                    style={{
                      borderRadius: 'var(--me-radius-card)',
                      background:
                        plan.color === 'teal' || plan.color === 'purple'
                          ? 'var(--me-brand-soft)'
                          : 'var(--me-bg-2)',
                    }}
                  >
                    <Icon
                      className='w-8 h-8'
                      style={{
                        color:
                          plan.color === 'teal' || plan.color === 'purple'
                            ? 'var(--me-brand)'
                            : 'var(--me-ink-2)',
                      }}
                    />
                  </div>
                  <h3
                    className='text-2xl mb-2'
                    style={{
                      color: 'var(--me-ink)',
                      fontFamily: 'var(--me-font-display)',
                      fontWeight: 500,
                      letterSpacing: '-0.01em',
                    }}
                  >
                    {plan.name}
                  </h3>
                  <p className='mb-4' style={{ color: 'var(--me-ink-2)' }}>
                    {plan.description}
                  </p>
                  <div className='flex items-baseline justify-center gap-2'>
                    <span
                      className='text-5xl'
                      style={{
                        color: 'var(--me-ink)',
                        fontFamily: 'var(--me-font-display)',
                        fontWeight: 500,
                        letterSpacing: '-0.02em',
                      }}
                    >
                      £{plan.price}
                    </span>
                    <span style={{ color: 'var(--me-ink-2)' }}>
                      / {plan.billingCycle}
                    </span>
                  </div>
                </div>

                {plan.price > 0 && <TrialOffer />}
                <MotionButton
                  whileHover={loadingPlan !== plan.id ? { scale: 1.05 } : {}}
                  whileTap={loadingPlan !== plan.id ? { scale: 0.95 } : {}}
                  onClick={() => handleSelectPlan(plan.id)}
                  disabled={loadingPlan !== null}
                  className={`w-full py-4 font-semibold mb-6 transition-colors flex items-center justify-center gap-2 ${
                    loadingPlan !== null ? 'opacity-50 cursor-not-allowed' : ''
                  }`}
                  style={{
                    borderRadius: 'var(--me-radius-card)',
                    background: plan.popular
                      ? 'var(--me-brand)'
                      : 'var(--me-bg-2)',
                    color: plan.popular
                      ? 'var(--me-on-brand)'
                      : 'var(--me-ink)',
                  }}
                >
                  {loadingPlan === plan.id ? (
                    <>
                      <div className='w-5 h-5 border-2 border-current border-t-transparent rounded-full animate-spin' />
                      Processing...
                    </>
                  ) : (
                    plan.cta
                  )}
                </MotionButton>
                {plan.id === 'agency' && !user && (
                  <Link
                    href={AGENCY_REGISTRATION_PATH}
                    className='mb-3 block text-center font-semibold underline'
                  >
                    Invited? Create an agency account
                  </Link>
                )}
                {plan.id === 'agency' && (
                  <Link
                    href={AGENCY_DEMO_PATH}
                    className='mb-6 block text-center font-semibold underline'
                  >
                    Request an agency demo
                  </Link>
                )}

                <div className='space-y-3'>
                  {plan.features.map((feature, i) => (
                    <div key={i} className='flex items-start gap-3'>
                      <Check
                        className='w-5 h-5 flex-shrink-0 mt-0.5'
                        style={{ color: 'var(--me-brand)' }}
                      />
                      <span style={{ color: 'var(--me-ink-2)' }}>
                        {feature}
                      </span>
                    </div>
                  ))}
                  {plan.notIncluded?.map((feature, i) => (
                    <div key={i} className='flex items-start gap-3'>
                      <X
                        className='w-5 h-5 flex-shrink-0 mt-0.5'
                        style={{ color: 'var(--me-ink-2)' }}
                      />
                      <span style={{ color: 'var(--me-ink-2)' }}>
                        {feature}
                      </span>
                    </div>
                  ))}
                </div>
              </MotionDiv>
            );
          })}
        </MotionDiv>

        {/* Features Comparison */}
        {userType === 'contractor' && (
          <MotionDiv
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className='p-8 mb-16'
            style={{
              background: 'var(--me-surface)',
              borderRadius: 'var(--me-radius-card)',
              boxShadow: 'var(--me-shadow-card)',
              border: '1px solid var(--me-line)',
            }}
          >
            <h2
              className='text-2xl text-center mb-8'
              style={{
                color: 'var(--me-ink)',
                fontFamily: 'var(--me-font-display)',
                fontWeight: 500,
                letterSpacing: '-0.02em',
              }}
            >
              Platform Fee Comparison
            </h2>
            <div className='grid grid-cols-1 md:grid-cols-3 gap-6'>
              <div
                className='text-center p-6'
                style={{
                  background: 'var(--me-bg-2)',
                  borderRadius: 'var(--me-radius-card)',
                }}
              >
                <p className='mb-2' style={{ color: 'var(--me-ink-2)' }}>
                  Basic Plan
                </p>
                <p
                  className='text-4xl mb-2'
                  style={{
                    color: 'var(--me-ink)',
                    fontFamily: 'var(--me-font-display)',
                    fontWeight: 500,
                  }}
                >
                  {formatPlatformFeePercent(PLATFORM_FEE_RATE_BY_TIER.basic)}
                </p>
                <p className='text-sm' style={{ color: 'var(--me-ink-2)' }}>
                  standard Basic rate
                </p>
              </div>
              <div
                className='text-center p-6'
                style={{
                  background: 'var(--me-brand-soft)',
                  borderRadius: 'var(--me-radius-card)',
                  border: '2px solid var(--me-brand)',
                }}
              >
                <p
                  className='font-semibold mb-2'
                  style={{ color: 'var(--me-brand)' }}
                >
                  Professional Plan
                </p>
                <p
                  className='text-4xl mb-2'
                  style={{
                    color: 'var(--me-brand)',
                    fontFamily: 'var(--me-font-display)',
                    fontWeight: 500,
                  }}
                >
                  {formatPlatformFeePercent(
                    PLATFORM_FEE_RATE_BY_TIER.professional
                  )}
                </p>
                <p className='text-sm' style={{ color: 'var(--me-brand-2)' }}>
                  {Math.round(
                    (1 -
                      PLATFORM_FEE_RATE_BY_TIER.professional /
                        PLATFORM_FEE_RATE_BY_TIER.basic) *
                      100
                  )}
                  % lower rate than Basic
                </p>
              </div>
              <div
                className='text-center p-6'
                style={{
                  background: 'var(--me-brand-soft)',
                  borderRadius: 'var(--me-radius-card)',
                }}
              >
                <p
                  className='font-semibold mb-2'
                  style={{ color: 'var(--me-brand)' }}
                >
                  Business Plan
                </p>
                <p
                  className='text-4xl mb-2'
                  style={{
                    color: 'var(--me-brand)',
                    fontFamily: 'var(--me-font-display)',
                    fontWeight: 500,
                  }}
                >
                  {formatPlatformFeePercent(
                    PLATFORM_FEE_RATE_BY_TIER.enterprise
                  )}
                </p>
                <p className='text-sm' style={{ color: 'var(--me-brand-2)' }}>
                  {Math.round(
                    (1 -
                      PLATFORM_FEE_RATE_BY_TIER.enterprise /
                        PLATFORM_FEE_RATE_BY_TIER.basic) *
                      100
                  )}
                  % lower rate than Basic
                </p>
              </div>
            </div>
          </MotionDiv>
        )}

        {/* FAQ Section */}
        <MotionDiv
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className='mb-16'
        >
          <div className='text-center mb-12'>
            <HelpCircle
              className='w-12 h-12 mx-auto mb-4'
              style={{ color: 'var(--me-brand)' }}
            />
            <h2
              className='text-3xl mb-4'
              style={{
                color: 'var(--me-ink)',
                fontFamily: 'var(--me-font-display)',
                fontWeight: 500,
                letterSpacing: '-0.02em',
              }}
            >
              Frequently Asked Questions
            </h2>
            <p
              className='max-w-2xl mx-auto'
              style={{ color: 'var(--me-ink-2)' }}
            >
              Have questions about our pricing? We've got answers.
            </p>
          </div>

          <div className='grid grid-cols-1 md:grid-cols-2 gap-6 max-w-6xl mx-auto'>
            {faqs.map((faq, index) => (
              <MotionDiv
                key={index}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: index * 0.1 }}
                className='p-6 transition-all'
                style={{
                  background: 'var(--me-surface)',
                  borderRadius: 'var(--me-radius-card)',
                  boxShadow: 'var(--me-shadow-card)',
                  border: '1px solid var(--me-line)',
                }}
              >
                <h3
                  className='font-bold mb-2'
                  style={{ color: 'var(--me-ink)' }}
                >
                  {faq.question}
                </h3>
                <p style={{ color: 'var(--me-ink-2)' }}>{faq.answer}</p>
              </MotionDiv>
            ))}
          </div>
        </MotionDiv>

        {/* CTA Section */}
        <MotionDiv
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className='p-12 text-center'
          style={{
            background:
              'linear-gradient(170deg, var(--me-brand-2) 0%, var(--me-brand) 100%)',
            borderRadius: 'var(--me-radius-card)',
            color: 'var(--me-on-brand)',
          }}
        >
          <Shield
            className='w-16 h-16 mx-auto mb-6'
            style={{ color: 'var(--me-brand-soft)' }}
          />
          <h2
            className='text-3xl mb-4'
            style={{
              fontFamily: 'var(--me-font-display)',
              fontWeight: 500,
              letterSpacing: '-0.02em',
            }}
          >
            Still have questions?
          </h2>
          <p
            className='text-xl mb-8 max-w-2xl mx-auto'
            style={{ color: 'var(--me-brand-soft)' }}
          >
            Our team is here to help you find the perfect plan for your needs.
          </p>
          <div className='flex flex-col sm:flex-row gap-4 justify-center'>
            <MotionButton
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              className='px-8 py-4 font-semibold transition-shadow'
              style={{
                background: 'var(--me-surface)',
                color: 'var(--me-brand)',
                borderRadius: 'var(--me-radius-card)',
              }}
              onClick={() =>
                router.push(
                  userType === 'homeowner'
                    ? AGENCY_DEMO_PATH
                    : '/contact?subject=Contractor%20plan%20enquiry'
                )
              }
            >
              {userType === 'homeowner'
                ? 'Request an agency demo'
                : 'Ask about contractor plans'}
            </MotionButton>
            <MotionButton
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              className='px-8 py-4 font-semibold transition-colors'
              style={{
                background: 'var(--me-brand-2)',
                color: 'var(--me-on-brand)',
                borderRadius: 'var(--me-radius-card)',
                border: '2px solid rgba(255, 255, 255, 0.3)',
              }}
              onClick={() => router.push('/help')}
            >
              View Documentation
            </MotionButton>
          </div>
        </MotionDiv>
      </div>
    </div>
  );
}
