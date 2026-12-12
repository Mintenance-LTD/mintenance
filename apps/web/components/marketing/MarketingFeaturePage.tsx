import type { LucideIcon } from 'lucide-react';
import { LandingNavigation } from '@/components/landing/landing-navigation';
import { Footer2025 } from '@/app/components/landing/Footer2025';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ProductDemos } from './ProductDemos';
import { PropertyHero, type Story } from './PropertyHero';
import { Closing, Steps } from './Sections';
import { FeatureExplorer } from './FeatureExplorer';

export interface MarketingFeature {
  icon: LucideIcon;
  title: string;
  description: string;
  screenshot: string;
  screenshotAlt: string;
  mobileScreenshot?: string;
  mobileAlt?: string;
}

type Props = {
  audience: 'homeowner' | 'contractor';
  hero: Story;
  featuresHeading: string;
  features: MarketingFeature[];
  trust: { title: string; description: string; icon: LucideIcon }[];
  closing: string;
};

export function MarketingFeaturePage({
  audience,
  hero,
  featuresHeading,
  features,
  trust,
  closing,
}: Props) {
  const contractor = audience === 'contractor';
  return (
    <ErrorBoundary>
      <div data-theme='mint-editorial'>
        <LandingNavigation />
        <main id='main-content' tabIndex={-1}>
          <PropertyHero story={hero} />
          <FeatureExplorer
            title={featuresHeading}
            features={features.map(({ icon: Icon, ...feature }) => ({
              ...feature,
              icon: <Icon size={24} aria-hidden />,
            }))}
          />
          <ProductDemos audience={audience} />
          <Steps
            eyebrow={
              contractor ? 'Running your trade' : 'Hiring with confidence'
            }
            title={
              contractor
                ? 'What to know before you bid.'
                : 'What to check before you hire.'
            }
            items={trust}
            more={{
              href: contractor ? '/verification' : '/how-it-works',
              label: contractor
                ? 'See the verification process'
                : 'See how it works',
            }}
          />
          <Closing
            title={closing}
            primary={hero.primary}
            secondary={{
              label: 'Compare plans',
              href: contractor
                ? '/pricing?audience=contractor#plans'
                : '/pricing#plans',
            }}
          />
        </main>
        <Footer2025 />
      </div>
    </ErrorBoundary>
  );
}
