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
import { getContractorPlans } from '../pricing/components/pricing-plans';

export const features = [
  {
    icon: Sparkles,
    title: 'Optional photo guidance',
    description:
      'Mint AI can help you describe a repair from photos. You choose who to hire.',
  },
  {
    icon: ShieldCheck,
    title: 'Secure Payments',
    description:
      'Stripe processes payments. Release depends on the recorded approval and applicable checks.',
  },
  {
    icon: Camera,
    title: 'Work photos',
    description:
      'Compare before and after photos when reviewing the completed work.',
  },
  {
    icon: MessageCircle,
    title: 'Job messages',
    description:
      'Direct messaging with your contractor to discuss details and stay updated.',
  },
  {
    icon: BarChart3,
    title: 'Compare quotes',
    description:
      'Review what each quote includes and agree on the price before work begins.',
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
      'Describe what needs fixing, upload photos and set your budget.',
  },
  {
    number: '2',
    icon: Users,
    title: 'Choose a contractor',
    description:
      'Compare proposals and check credentials. Both sides sign the agreement before the customer funds the job.',
  },
  {
    number: '3',
    icon: CheckCircle2,
    title: 'Review the work',
    description:
      'Check the work and photos before approving completion. Raise any concerns before you approve.',
  },
];

export const pricingPlans = getContractorPlans(false).map((plan) => ({
  name: plan.name,
  price: `£${plan.price}`,
  period: '/month',
  description: plan.description,
  features: plan.features,
  cta: 'Join the waitlist',
  highlighted: plan.id === 'basic',
}));
