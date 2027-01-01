import { describe, expect, it } from 'vitest';
import { cashFlowDigestTemplate } from '@/lib/email-templates/cashflow-digest';
import {
  jobCompletedTemplate,
  workApprovedTemplate,
} from '@/lib/email-templates/jobs';
import {
  paymentConfirmationTemplate,
  paymentReceivedTemplate,
  paymentReleasedTemplate,
} from '@/lib/email-templates/payments';
import { HOMEOWNER_FEATURES } from '@/lib/feature-access-homeowner';
import { getFlowByUserType } from '@/lib/onboarding/flows';

const job = {
  homeownerName: 'Homeowner',
  contractorName: 'Repairs & Co',
  jobTitle: 'Tap repair',
  viewUrl: 'https://www.mintenance.co.uk/jobs/test-job',
};
const payment = { ...job, amount: 125.5 };

describe('job payment messages', () => {
  it.each([
    ['payer', paymentConfirmationTemplate(payment, ''), 'funding is confirmed'],
    [
      'contractor',
      paymentReceivedTemplate(payment, ''),
      'Check the job before starting',
    ],
    ['completion', jobCompletedTemplate(payment, ''), 'is awaiting review'],
    [
      'unpriced completion',
      jobCompletedTemplate(job, ''),
      'Payment is awaiting review',
    ],
    [
      'approval',
      workApprovedTemplate(payment, ''),
      'Approval does not confirm that a transfer has been sent',
    ],
    [
      'release',
      paymentReleasedTemplate(payment, ''),
      'current transfer and bank payout status',
    ],
    [
      'weekly summary',
      cashFlowDigestTemplate(
        {
          ...job,
          weekStart: '2027-01-04',
          weekEnd: '2027-01-10',
          activeEscrowTotal: 125.5,
          activeEscrowCount: 1,
          earnedThisWeek: 0,
          jobsCompleted: 1,
          releasingNextWeek: 125.5,
        },
        ''
      ),
      'Release estimates depend on the review',
    ],
  ] as const)('describes the %s stage in HTML and text', (_, email, note) => {
    expect(email.subject).not.toMatch(/escrow/i);
    for (const body of [email.html, email.text]) {
      expect(body).toContain(note);
      expect(body).toContain(job.viewUrl);
      expect(body).not.toMatch(/escrow|guaranteed payment/i);
    }
  });

  it('keeps credits separate from the amount paid and escapes the counterparty', () => {
    const email = paymentConfirmationTemplate(
      { ...payment, creditApplied: 5 },
      ''
    );
    expect(email.subject).toContain('£125.50 funded');
    expect(email.html).toContain('Repairs &amp; Co');
    for (const body of [email.html, email.text]) {
      expect(body).toContain('£120.50 paid by you');
      expect(body).toContain('£5.00 of Mintenance credit');
    }
  });

  it('keeps the existing feature and tutorial links while explaining funding after signing', () => {
    const feature = HOMEOWNER_FEATURES.HOMEOWNER_ESCROW;
    const step = getFlowByUserType('homeowner').steps.find(
      (item) => item.id === 'payments'
    );
    expect(feature.id).toBe('HOMEOWNER_ESCROW');
    expect(step?.href).toBe('/payments');
    expect(step?.description).toMatch(/after both parties sign.*Stripe/i);
    expect(step?.description).toMatch(/review deadline/i);
    expect(
      [feature.name, feature.description, step?.title, step?.description].join(
        ' '
      )
    ).not.toMatch(/escrow|when you accept a bid|until you approve/i);
  });
});
