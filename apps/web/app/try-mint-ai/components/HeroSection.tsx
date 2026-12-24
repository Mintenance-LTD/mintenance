import { PageHead } from '@/components/marketing/Sections';
import { Actions } from '@/components/marketing/PropertyHero';
export function HeroSection() {
  return (
    <PageHead
      photo='visit'
      eyebrow='Mint AI'
      title='Turn a photo into a clearer repair brief.'
      description='Check photos before an in-person inspection. This beta cannot diagnose damage, rule out danger or estimate a repair price.'
    >
      <Actions
        primary={{ href: '#upload-section', label: 'Choose photos' }}
        secondary={{
          href: '/for-homeowners',
          label: 'Explore homeowner tools',
        }}
      />
    </PageHead>
  );
}
