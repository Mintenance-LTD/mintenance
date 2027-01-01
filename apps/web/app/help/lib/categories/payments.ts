/**
 * Payments & Billing Category
 * Help articles about payments, invoices, and billing
 */

import type { Category } from './types';
import {
  JOB_PAYMENT_PROCESS,
  JOB_PAYMENT_REVIEW,
} from '@/lib/marketing/job-payment-copy';
import {
  PAYMENT_METHODS,
  PAYMENT_RELEASE_TIMING,
} from '@/lib/marketing/public-journey';

export const paymentsCategory: Category = {
  id: 'payments',
  name: 'Payments & Billing',
  icon: 'credit-card',
  color: '#06B6D4',
  articles: [
    { 
      title: 'How payments work', 
      content: 'How Stripe processes payments and when a transfer can be released.',
      fullContent: `# How payments work

${JOB_PAYMENT_PROCESS}

1. Agree the scope, price and payment stages, then both sign the job agreement.
2. The payer funds the job through Stripe. Confirm funding in the job record before work starts.
3. The contractor submits evidence of the finished work for review.
4. The homeowner records their decision on the job.

${JOB_PAYMENT_REVIEW}

## Release and bank arrival

${PAYMENT_RELEASE_TIMING}

Check the payment details on the job for its current status. Private work orders let an agency record work with its own contractor without moving money through Mintenance.`,
    },
    {
      title: 'Payment methods accepted',
      content: 'Find the payment options available for your job.',
      fullContent: `# Payment methods accepted

${PAYMENT_METHODS}

Check the amount before confirming. Your bank may ask you to authenticate the payment. If you leave checkout early, check the job’s payment status before trying again.`,
    },
    {
      title: 'Releasing payment',
      content: 'How to review completed work and check the release status.',
      fullContent: `# Releasing payment

${JOB_PAYMENT_REVIEW}

Compare the photos and completed work with the agreed scope. Check the agreed stages if your job involves several payments. Record any problems through the job and keep the agreement, messages and photos.

## After approval

${PAYMENT_RELEASE_TIMING}

If the job offers immediate release and you choose it, you waive the usual platform hold. Other release checks still apply. You keep your statutory rights.`,
    },
    {
      title: 'Refunds and disputes',
      content: 'What to do if the work or payment differs from the agreement.',
      fullContent: `# Refunds and disputes

Report the problem through the job as soon as possible. Include the agreement, photos, messages and relevant payment records. If you notice an unrecognised charge, contact your payment provider and Mintenance support promptly.

Support can check the payment status and review the evidence with both parties. Refunds depend on the circumstances and applicable rights. Ask whether a refund has been requested, submitted or completed. Your bank may need additional time to show it.`,
    },
    {
      title: 'Dispute resolution process',
      content: 'How to report a dispute and follow the review.',
      fullContent: `# Dispute resolution process

1. Open the job and describe the problem. Include the dates, agreed work and what you would like put right.
2. Attach the agreement, messages and any relevant photos or payment records.
3. Check for requests for further evidence. An open dispute can delay release while the team reviews it.

The time needed depends on the evidence and payment status. Contact support for an update. The platform review does not limit your statutory rights or the options available through your payment provider.`,
    },
    { 
      title: 'Submitting evidence for disputes', 
      content: 'What documentation and evidence you need to support your dispute claim.',
      fullContent: `# Submitting Evidence for Disputes

Strong evidence helps resolve disputes fairly and quickly.

## Required Evidence

### Photos/Videos
- Clear images of issues
- Before and after photos
- Multiple angles
- Close-up details
- Video if helpful

### Documents
- Original quote/agreement
- Communication records
- Payment receipts
- Timeline documentation
- Any relevant contracts

## Evidence Guidelines

### Photo Tips
- Use good lighting
- Take clear, focused images
- Include date stamps
- Show context
- Multiple angles

### Document Tips
- Keep all communications
- Save agreements
- Document timeline
- Note important dates
- Keep receipts

## What to Include

- **Issue Description**: Clear explanation
- **Timeline**: When issues occurred
- **Communication**: All relevant messages
- **Photos**: Visual evidence
- **Expectations**: What was agreed

## Organising Evidence

- Label photos clearly
- Date all documents
- Create timeline
- Highlight key points
- Make it easy to review

## Submitting

- Upload all evidence
- Provide clear description
- Be honest and accurate
- Respond to questions
- Cooperate with review`
    },
    { 
      title: 'Mediation services', 
      content: 'How to ask about mediation for an unresolved dispute.',
      fullContent: `# Mediation services

If a dispute remains open, contact support through the job to ask whether mediation is available. Share the signed agreement, a timeline and any steps already taken to resolve the problem.

Ask how the review affects your payment and when to expect the next update. Keep a written record of any agreement and check the payment status separately.`,
    },
    { 
      title: 'VAT and invoices', 
      content: 'Where to ask for a job invoice or help with a payment record.',
      fullContent: `# VAT and invoices

Ask the tradesperson for an invoice for the work. If you need a VAT breakdown, check with them before accepting the quote. Keep the agreed quote, invoice and payment confirmation together.

For a question about a Mintenance subscription, contact support with the invoice reference, date and amount. Never include full card details in a message.`,
    },
  ],
};
