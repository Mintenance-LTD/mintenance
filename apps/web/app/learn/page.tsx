import { LandingNavigation } from '@/components/landing/landing-navigation';
import { Footer2025 } from '@/app/components/landing/Footer2025';
import { PageHead } from '@/components/marketing/Sections';
import { ProductDemos } from '@/components/marketing/ProductDemos';
import { AudienceLinks } from '@/components/marketing/AudienceLinks';
export const metadata = {
  title: 'Learn | Mintenance',
  description:
    'Watch short walkthroughs of the Mintenance app for property owners and tradespeople.',
};
export default function LearnPage() {
  return (
    <div data-theme='mint-editorial'>
      <LandingNavigation />
      <main id='main-content'>
        <PageHead
          eyebrow='Learning centre'
          title='Get to know the app.'
          photo='trade'
          description='Walk through a real task in under a minute. Each tour includes captions and a written guide.'
        />
        <ProductDemos />
        <AudienceLinks />
      </main>
      <Footer2025 />
    </div>
  );
}
