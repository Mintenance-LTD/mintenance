import { useSearchParams } from 'next/navigation';
import { PageHead } from '@/components/marketing/Sections';
export default function ContactHero() {
  const agency = useSearchParams().get('category') === 'agency-demo';
  return agency ? (
    <PageHead
      photo='agency'
      eyebrow='Agency demo'
      title='Show us how you manage repairs.'
      description='Tell us about your portfolio and the tasks you’d like to explore. We’ll get in touch to arrange a walkthrough.'
    />
  ) : (
    <PageHead
      photo='visit'
      eyebrow='Contact us'
      title='How can we help?'
      description='Tell us about your job, account or payment so we can help with the next step.'
    />
  );
}
