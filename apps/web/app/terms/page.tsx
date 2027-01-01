import Link from 'next/link';
import { trialTerms } from './subscription-terms';
import { LegalPageLayout } from '@/components/legal/LegalPageLayout';
import { JOB_PAYMENT_PROCESS } from '@/lib/marketing/job-payment-copy';
import {
  CUSTOMER_TERMS_VERSION,
  CUSTOMER_TERMS_DATE,
  CUSTOMER_TERMS_SECTIONS,
  CANCELLATION_NOTICE,
  EARLY_START_REQUEST,
  FULL_PERFORMANCE_ACKNOWLEDGEMENT,
} from '@mintenance/shared';
export const metadata = {
  title: 'Customer terms | Mintenance',
  description:
    'Read the Mintenance customer terms, including job payment release, bank payouts, subscriptions and cancellation rights.',
};
export default function TermsPage() {
  return (
    <LegalPageLayout title='Customer terms' lastUpdated={CUSTOMER_TERMS_DATE}>
      <p>
        Version {CUSTOMER_TERMS_VERSION}. Effective {CUSTOMER_TERMS_DATE}. These
        terms cover the website and mobile apps.
      </p>
      <p>
        <a href='/legal/customer-terms-2026-11-03.txt' download>
          Download the general customer terms
        </a>{' '}
        · <Link href='/privacy'>Privacy notice</Link> ·{' '}
        <Link href='/support'>Get help</Link>
      </p>
      <aside aria-label='Job payment guide' className='mb-8'>
        <p>
          {JOB_PAYMENT_PROCESS} See section 5 below for the release conditions
          and bank payout timing.
        </p>
      </aside>
      <section id='subscription-trials' className='mb-8 scroll-mt-24'>
        <h2>Subscription trials and automatic renewal</h2>
        {trialTerms.map((text) => (
          <p key={text}>{text}</p>
        ))}
        <p>
          <a href='/terms/download-trial' download>
            Download the subscription trial terms
          </a>
        </p>
        <p>
          <Link href='/pricing'>Compare plans</Link> ·{' '}
          <Link href='/homeowner/subscription'>
            Manage a homeowner or agency plan
          </Link>{' '}
          ·{' '}
          <Link href='/contractor/subscription'>Manage a contractor plan</Link>
        </p>
      </section>
      {CUSTOMER_TERMS_SECTIONS.map((section) => (
        <section key={section.title} className='mb-8'>
          <h2>{section.title}</h2>
          {section.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </section>
      ))}
      <section>
        <h2>Early-start choices</h2>
        <p>
          These choices are offered separately when you sign your job agreement.
          Neither is selected automatically. You may sign without requesting an
          early start.
        </p>
        <p>{EARLY_START_REQUEST}</p>
        <p>{FULL_PERFORMANCE_ACKNOWLEDGEMENT}</p>
      </section>
      <section>
        <h2>Cancellation notice</h2>
        <p>
          You may use this form, the cancellation option on your contract, or
          any clear statement to the contractor copied to{' '}
          <a href='mailto:admin@mintenance.co.uk'>admin@mintenance.co.uk</a>.
          You do not have to use this form.
        </p>
        <pre className='whitespace-pre-wrap text-sm'>{CANCELLATION_NOTICE}</pre>
      </section>
    </LegalPageLayout>
  );
}
