import {
  Sparkles,
  ShieldCheck,
  Camera,
  MessageCircle,
  BarChart3,
  LayoutDashboard,
  ClipboardList,
  Users,
  CheckCircle2,
} from 'lucide-react';

export const features = [
  {
    icon: Sparkles,
    title: 'Smart Matching',
    description:
      'AI matches you with the right contractor based on job type, location, and reviews.',
  },
  {
    icon: ShieldCheck,
    title: 'Secure Payments',
    description:
      'Stripe processes payments. Release depends on the recorded approval and applicable checks.',
  },
  {
    icon: Camera,
    title: 'Photo Verification',
    description:
      'Before and after photo proof of work so you can see exactly what was done.',
  },
  {
    icon: MessageCircle,
    title: 'Real-Time Chat',
    description:
      'Direct messaging with your contractor to discuss details and stay updated.',
  },
  {
    icon: BarChart3,
    title: 'Transparent Pricing',
    description:
      'Compare quotes side by side with no hidden fees or surprise charges.',
  },
  {
    icon: LayoutDashboard,
    title: 'Professional Dashboard',
    description:
      'Track all your jobs, payments, and communications in one organised place.',
  },
];

export const steps = [
  {
    number: '1',
    icon: ClipboardList,
    title: 'Post Your Job',
    description:
      'Describe what needs fixing, upload photos, and set your budget. It takes under two minutes.',
  },
  {
    number: '2',
    icon: Users,
    title: 'Get Matched',
    description:
      'Receive competitive quotes from vetted, local contractors ready to help.',
  },
  {
    number: '3',
    icon: CheckCircle2,
    title: 'Job Done',
    description:
      'Approve the completed work with photo evidence and release payment securely.',
  },
];

export const pricingPlans = [
  {
    name: 'Homeowners',
    price: 'FREE',
    period: '',
    description: 'Everything you need to get your property maintained.',
    features: [
      'Post unlimited jobs',
      'Receive contractor quotes',
      'Escrow payment protection',
      'Before/after photo verification',
      'Real-time messaging',
    ],
    cta: 'Get Started Free',
    highlighted: false,
  },
  {
    name: 'Contractors Professional',
    price: '\u00A329',
    period: '/month',
    description: 'Start winning jobs and growing your business.',
    features: [
      'Unlimited job bids',
      'Featured in search results',
      'Advanced analytics dashboard',
      'Priority support',
      'Lead recommendations',
    ],
    cta: 'Go Professional',
    highlighted: true,
  },
  {
    name: 'Contractors Business',
    price: '\u00A399',
    period: '/month',
    description: 'For established businesses and teams.',
    features: [
      'Everything in Professional',
      'Dedicated account manager',
      'Team member accounts',
      'API access & custom branding',
      'White-label invoicing',
    ],
    cta: 'Contact Sales',
    highlighted: false,
  },
];
