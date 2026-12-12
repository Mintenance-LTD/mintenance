import { PageHead } from '@/components/marketing/Sections';
import { Actions } from '@/components/marketing/PropertyHero';
export function HeroSection() {
  return (
    <PageHead
      photo='visit'
      eyebrow='Mint AI'
      title='Turn a photo into a clearer repair brief.'
      description='Get a starting point for describing damage and estimating the work. Have a qualified contractor confirm the diagnosis and price.'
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
