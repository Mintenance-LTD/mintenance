import { ProductDemos } from '@/components/marketing/ProductDemos';
import { PageHead, Closing } from '@/components/marketing/Sections';
import { RepairJourney } from '@/components/marketing/RepairJourney';
import { FAQSection } from '@/components/landing/faq-section';
import { Actions } from '@/components/marketing/PropertyHero';

export function HowItWorksClient() {
  return (
    <div data-theme='mint-editorial'>
      <PageHead
        eyebrow='How it works'
        title='One job, both sides of the story.'
        photo='visit'
        description='See who does what at each stage of a repair, from reporting a problem to reviewing the work.'
      >
        <Actions
          primary={{ href: '#steps', label: 'Explore the steps' }}
          secondary={{ href: '#watch-demo', label: 'Watch demos' }}
        />
      </PageHead>
      <RepairJourney />
      <ProductDemos />
      <FAQSection />
      <Closing
        title='Find a plan that fits.'
        primary={{ href: '/pricing', label: 'Compare plans' }}
        secondary={{ href: '/contact', label: 'Contact us' }}
      />
    </div>
  );
}
