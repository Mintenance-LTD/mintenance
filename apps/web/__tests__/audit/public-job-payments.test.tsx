import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import FAQPageClient from '@/app/faq/components/FAQPageClient';
import { metadata as faqMetadata } from '@/app/faq/page';
import { paymentsCategory } from '@/app/help/lib/categories/payments';
import { tradespeopleCategory } from '@/app/help/lib/categories/tradespeople';
import SafetyPage from '@/app/safety/page';
import TermsPage from '@/app/terms/page';
import { AuthBrandSide } from '@/components/auth/AuthBrandSide';
import { ContractorCTA } from '@/components/landing/contractor-cta';
import { TrustIndicators } from '@/components/landing/trust-indicators';
import {
  PAYMENT_METHODS,
  PAYMENT_RELEASE_TIMING,
} from '@/lib/marketing/public-journey';

vi.mock('next/image', () => ({ default: () => null }));
vi.mock('@/app/components/landing/LandingNavigation', () => ({
  LandingNavigation: () => null,
}));
vi.mock('@/app/components/landing/Footer2025', () => ({
  Footer2025: () => null,
}));

describe('public job payment explanations', () => {
  it('lets a customer search for escrow and find the actual review process', () => {
    const { container } = render(<FAQPageClient />);
    fireEvent.change(
      screen.getByLabelText('Search frequently asked questions'),
      { target: { value: 'escrow' } }
    );
    const question = screen.getByRole('button', { name: /money in escrow/i });
    fireEvent.click(question);
    expect(question).toHaveAttribute('aria-expanded', 'true');
    expect(container).toHaveTextContent(
      /Stripe does not provide an escrow service/
    );
    expect(container).toHaveTextContent(/automatic approval.*review deadline/);
    expect(faqMetadata.description).toMatch(/release checks and bank payouts/);
  });

  it('keeps the web guide distinct from the versioned customer terms', () => {
    const { container } = render(<TermsPage />);
    expect(
      screen.getByRole('complementary', { name: 'Job payment guide' })
    ).toHaveTextContent(/Stripe does not provide an escrow service/);
    expect(container).toHaveTextContent(/48-hour platform release hold/);
    expect(container).toHaveTextContent(/seven-day automatic-approval timer/);
    expect(
      screen.getByText('Download the general customer terms')
    ).toHaveAttribute('href', '/legal/customer-terms-2026-11-03.txt');
  });

  it('explains release checks without implying a guarantee on every job', () => {
    const { container } = render(<SafetyPage />);
    expect(container).toHaveTextContent(/Stripe processes job payments/);
    expect(container).toHaveTextContent(/automatic approval deadline/);
    expect(container).not.toHaveTextContent(
      /protected payment on every job|PCI DSS compliant/i
    );
  });

  it('distinguishes confirmed funding from release and bank arrival', () => {
    const { container } = render(
      <>
        <AuthBrandSide title='Sign up' description='Homeowner' />
        <TrustIndicators />
        <ContractorCTA />
      </>
    );
    expect(container).toHaveTextContent(/pay through Stripe/i);
    expect(container).toHaveTextContent(PAYMENT_RELEASE_TIMING);
    expect(container).not.toHaveTextContent(
      /escrow|you approve before payment releases|(?:funds|payment) secured/i
    );
  });

  it('keeps both help catalogues consistent with checkout and payout timing', () => {
    const customer = paymentsCategory.articles
      .map((article) => article.fullContent)
      .join(' ');
    const contractor = tradespeopleCategory.articles.find(
      (article) => article.title === 'Receiving payments'
    )?.fullContent;
    expect(customer).toContain(PAYMENT_METHODS);
    expect(customer).toContain('Ask the tradesperson for an invoice');
    expect(customer).not.toMatch(/Automatic invoices|VAT breakdown included/i);
    expect(customer).toContain('without moving money through Mintenance');
    for (const text of [customer, contractor]) {
      expect(text).toContain(PAYMENT_RELEASE_TIMING);
      expect(text).not.toMatch(
        /PayPal|released upon approval|all major cards|within 24 hours/i
      );
    }
  });
});
