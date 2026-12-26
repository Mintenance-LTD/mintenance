import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  CTASection,
  TrustSection,
} from '@/app/contractors/components/ContractorBrowseSections';
import FAQPageClient from '@/app/faq/components/FAQPageClient';
import PressPage, { metadata } from '@/app/press/page';
import { PRICING_FAQS } from '@/app/pricing/components/pricing-plans';
import {
  CONTRACTOR_PLAN_FEES,
  PAYMENT_METHODS,
} from '@/lib/marketing/public-journey';

vi.mock('next/image', () => ({ default: () => null }));
vi.mock('@/app/components/landing/LandingNavigation', () => ({
  LandingNavigation: () => null,
}));
vi.mock('@/app/components/landing/Footer2025', () => ({
  Footer2025: () => null,
}));

describe('public product claims', () => {
  it('describes the beta and optional photo guidance without announcing a launch', () => {
    const { container } = render(<PressPage />);
    expect(metadata.description).toMatch(/invitation-only beta/i);
    expect(container).toHaveTextContent(/invitation-only beta/i);
    expect(container).toHaveTextContent(/optional.*customers choose/i);
    expect(container).not.toHaveTextContent(/launch|perfect contractors/i);
    expect(
      screen.getByRole('link', { name: /how a repair works/i })
    ).toHaveAttribute('href', '/how-it-works');
  });

  it('explains the checks customers should make without promising response times or guaranteed cover', () => {
    const { container } = render(
      <>
        <TrustSection />
        <CTASection />
      </>
    );
    expect(container).toHaveTextContent(/current proof of insurance/i);
    expect(container).toHaveTextContent(/depend on local availability/i);
    expect(container).toHaveTextContent(/payments processed by stripe/i);
    expect(container).not.toHaveTextContent(
      /escrow|thousands|24 hours|background checks|insurance verified/i
    );
  });

  it('shows invitation and hiring guidance in the searchable FAQ', () => {
    const { container } = render(<FAQPageClient />);
    expect(container).toHaveTextContent(/beta access is by invitation/i);
    expect(container).toHaveTextContent(/you decide who to hire/i);
    expect(container).not.toHaveTextContent(
      /our ai analyses|quality bids|live chat|change account type/i
    );
    fireEvent.change(
      screen.getByLabelText('Search frequently asked questions'),
      {
        target: { value: 'payment methods' },
      }
    );
    const button = screen.getByRole('button', {
      name: /what payment methods/i,
    });
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(container).toHaveTextContent(PAYMENT_METHODS);
  });

  it('uses the same fees and checkout guidance on the FAQ and pricing pages', () => {
    const { container } = render(<FAQPageClient />);
    expect(container).toHaveTextContent(CONTRACTOR_PLAN_FEES);
    expect(PAYMENT_METHODS).toMatch(/methods shown at checkout/i);
    expect(
      PRICING_FAQS.find(({ question }) => /payment methods/i.test(question))
        ?.answer
    ).toBe(PAYMENT_METHODS);
    expect(
      PRICING_FAQS.some(({ answer }) => answer.includes(CONTRACTOR_PLAN_FEES))
    ).toBe(true);
  });
});
