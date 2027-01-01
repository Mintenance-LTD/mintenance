import { Questions } from '@/components/marketing/Sections';
import {
  CONTRACTOR_PLAN_FEES,
  PAYMENT_RELEASE_TIMING,
} from '@/lib/marketing/public-journey';

export function FAQSection() {
  return (
    <Questions
      items={[
        {
          q: 'Can I manage more than one property?',
          a: 'Yes. Each property has its own repair history. Letting agents can also collect tenant reports and assign follow-up to a team member.',
        },
        {
          q: 'How are contractors checked?',
          a: 'Our team reviews the business details, insurance and credentials contractors submit before they can bid. Check the qualifications required for your particular job before you hire.',
        },
        {
          q: 'How much does Mintenance cost?',
          a:
            'Posting a job is free. Contractors can start on Basic without a monthly subscription. ' +
            CONTRACTOR_PLAN_FEES,
        },
        {
          q: 'When does the contractor get paid?',
          a:
            'Once both sides sign, the customer funds the job through Stripe. The contractor submits evidence of the finished work for review. ' +
            PAYMENT_RELEASE_TIMING,
        },
        {
          q: 'What if something needs putting right?',
          a: 'Raise the issue before approving the job. Keep photos, messages and the signed agreement together so support can review what happened.',
        },
        {
          q: 'Do I have to use Mint AI?',
          a: 'No. You can describe a job yourself or use photo guidance to help draft the details. Confirm the scope and price with a qualified contractor.',
        },
      ]}
    />
  );
}
