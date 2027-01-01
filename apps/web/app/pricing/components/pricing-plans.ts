import { Star, Building2, Users, Zap, Crown } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { TRIAL_OFFER } from '@/components/checkout/TrialTerms';
import {
  CONTRACTOR_FEE_LABELS,
  CONTRACTOR_PLAN_FEES,
  PAYMENT_METHODS,
} from '@/lib/marketing/public-journey';

export interface PricingPlan {
  id: string;
  name: string;
  icon: LucideIcon;
  price: number;
  billingCycle: string;
  description: string;
  features: string[];
  notIncluded?: string[];
  popular?: boolean;
  cta: string;
  color: string;
}

export function getHomeownerPlans(isAnnual: boolean): PricingPlan[] {
  return [
    {
      id: 'free',
      name: 'Free',
      icon: Star,
      price: 0,
      billingCycle: 'forever',
      description: 'Everything you need for your home',
      features: [
        'Post unlimited jobs',
        'Manage 1 property',
        'Compare contractor bids',
        'View contractor profiles',
        'Standard messaging',
        'Payment protection',
        'Review system',
        'AI building assessment',
      ],
      notIncluded: [
        'Compliance dashboard & expiry reminders',
        'Tenant reporting links',
        'Recurring maintenance scheduling',
        'Multiple properties',
      ],
      cta: 'Get Started Free',
      color: 'gray',
    },
    {
      id: 'landlord',
      name: 'Landlord',
      icon: Building2,
      price: isAnnual ? 249 : 24.99,
      billingCycle: isAnnual ? 'year' : 'month',
      description: 'Complete management for landlords with up to 25 properties',
      features: [
        'Free features, with a higher property limit',
        'Up to 25 properties',
        'Compliance dashboard (gas, electrical, EPC)',
        'Expiry reminders (90/30/7 days)',
        'One-click renewal job creation',
        'Tenant reporting links',
        'Tenant & contact records',
        'Recurring maintenance scheduling',
        'Per-property spend analytics',
        'Priority contractor matching',
      ],
      popular: true,
      cta: 'Choose Landlord',
      color: 'teal',
    },
    {
      id: 'agency',
      name: 'Agency',
      icon: Users,
      price: isAnnual ? 499 : 49.99,
      billingCycle: isAnnual ? 'year' : 'month',
      description: 'Multi-user portfolio management for letting agents',
      features: [
        'Landlord features, with unlimited properties',
        'Unlimited properties',
        'Team member invites (up to 10)',
        'Role-based access (admin/manager/viewer)',
        'Activity audit log',
        'Bulk job posting',
        'Bulk compliance export (PDF)',
        'Year-over-year comparison',
        'Dedicated support',
      ],
      cta: 'Choose Agency',
      color: 'purple',
    },
  ];
}

/**
 * 2026-05-22 — Sprint 1 of feat/tiered-pricing.
 *
 * Aligned with code reality:
 * - Fees changed 15/10/7 → 12/8/5 (single source of truth in
 *   feature-access-config.ts PLATFORM_FEE_RATE_BY_TIER). Sprint 2 wires
 *   FeeCalculationService to read this so the % advertised here is the %
 *   actually charged.
 * - Basic gains a 3-active-jobs cap. Enforced at bid-accept time in Sprint 2.
 * - Pro bid limit corrected: was 50 in code but advertised as unlimited;
 *   config bumped to 'unlimited' in feature-access-contractor.ts.
 * - Dropped from landing (no code consumer, no roadmap to build):
 *   dedicated account manager, custom branding, white-label invoicing,
 *   advanced automation tools, social feed.
 * - "Lead recommendations" is the consolidated name for the marketing/lead
 *   features we'll actually build (daily push+email digest, Sprint 3).
 */
export function getContractorPlans(isAnnual: boolean): PricingPlan[] {
  return [
    {
      id: 'basic',
      name: 'Basic',
      icon: Star,
      price: 0,
      billingCycle: 'month',
      description: 'Get started and build your reputation',
      features: [
        'Create business profile',
        'Bid on 10 jobs per month',
        'Work on up to 3 jobs at a time',
        `${CONTRACTOR_FEE_LABELS.basic} platform fee`,
        'Basic messaging',
        'Review collection',
        'Payment processing',
      ],
      notIncluded: [
        'Unlimited bids & active jobs',
        'Matching score boost',
        'Advanced analytics',
      ],
      cta: 'Start Free',
      color: 'gray',
    },
    {
      id: 'professional',
      name: 'Professional',
      icon: Zap,
      price: isAnnual ? 290 : 29,
      billingCycle: isAnnual ? 'year' : 'month',
      description: 'For growing contractor businesses',
      features: [
        'Everything in Basic',
        'Unlimited job bids',
        'Unlimited active jobs',
        `${CONTRACTOR_FEE_LABELS.professional} platform fee`,
        'Matching score boost',
        'Advanced analytics dashboard',
        'Priority support',
        'Lead recommendations (daily digest)',
      ],
      popular: true,
      cta: 'Choose Professional',
      color: 'teal',
    },
    {
      id: 'enterprise',
      name: 'Business',
      icon: Crown,
      price: isAnnual ? 990 : 99,
      billingCycle: isAnnual ? 'year' : 'month',
      description: 'For established businesses and teams',
      features: [
        'Everything in Professional',
        `${CONTRACTOR_FEE_LABELS.business} platform fee`,
        'Higher matching score boost',
        'Team member accounts (up to 10)',
        'API access',
        'Phone support',
        'Custom reports & data exports',
      ],
      cta: 'Choose Business',
      color: 'purple',
    },
  ];
}

export const PRICING_FAQS = [
  {
    question: 'How does the free trial work?',
    answer:
      TRIAL_OFFER +
      ' Cancel in subscription settings. Switching plans does not start another trial. Existing founding members keep their included features without a subscription.',
  },
  {
    question: 'Can I switch plans at any time?',
    answer:
      'You can request a plan change in subscription settings. A change can trigger a prorated charge. Scheduled cancellation stops renewal at the end of the paid period.',
  },
  {
    question: 'Can I start without a paid subscription?',
    answer:
      'Yes. Homeowners can use Free and contractors can use Basic without a paid subscription or trial. Contractor platform fees still apply to jobs.',
  },
  {
    question: 'What payment methods do you accept?',
    answer: PAYMENT_METHODS,
  },
  {
    question: 'Are there any hidden fees?',
    answer: `There are no per-lead fees. Paid subscriptions are optional. ${CONTRACTOR_PLAN_FEES}`,
  },
  {
    question: "What if I need more than what's included?",
    answer:
      'Contact our sales team for custom enterprise plans tailored to your specific needs.',
  },
  {
    question: 'Do you offer refunds?',
    answer:
      'Annual plans include a 30-day money-back guarantee. To request it, contact admin@mintenance.co.uk with your subscription reference. Cancelling renewal does not submit a refund request. Your statutory rights are unaffected.',
  },
];
