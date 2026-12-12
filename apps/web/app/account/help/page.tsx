import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUserFromCookies } from '@/lib/auth';
import DashboardLayout from '@/app/dashboard/layout';
import { HomeownerPageWrapper } from '@/app/dashboard/components/HomeownerPageWrapper';
import { ContractorAccountShell } from '@/app/contractor/components/ContractorAccountShell';
import { SupportInbox } from '@/components/support/SupportInbox';
import FAQPageClient from '@/app/faq/components/FAQPageClient';
import { accountHelpReturnPath } from '@/lib/support/account-help';

export const metadata = { title: 'Account help | Mintenance' };

export default async function AccountHelpPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const user = await getCurrentUserFromCookies();
  if (!user) redirect('/login?redirect=%2Faccount%2Fhelp');
  if (user.role === 'admin') redirect('/admin/support');

  const from = accountHelpReturnPath((await searchParams).from);
  const dashboard =
    user.role === 'contractor'
      ? '/contractor/dashboard-enhanced'
      : '/dashboard';
  const content = (
    <section className='mx-auto max-w-5xl p-6 py-10'>
      <Link href={from ?? dashboard} className='mb-4 inline-block underline'>
        {from ? 'Back to your previous page' : 'Back to dashboard'}
      </Link>
      <h1 className='mb-4 text-3xl font-semibold'>Account help</h1>
      <p className='mb-6'>
        Ask about your account, a job or a payment. You can read and reply to
        your cases here.
      </p>
      {user.role === 'homeowner' &&
        from &&
        /^\/(landlord|agency-work|portfolio)(\/|$)/.test(from) && (
          <Link
            href='/landlord/support'
            className='mb-6 inline-block underline'
          >
            Priority support for your workspace
          </Link>
        )}
      <section id='support-cases' aria-label='Support cases'>
        <SupportInbox key={user.id} signedIn />
      </section>
      <details className='mt-8'>
        <summary className='cursor-pointer font-semibold'>
          Browse frequently asked questions
        </summary>
        <FAQPageClient embedded />
      </details>
    </section>
  );

  return user.role === 'contractor' ? (
    <ContractorAccountShell authUser={user}>{content}</ContractorAccountShell>
  ) : (
    <DashboardLayout>
      <HomeownerPageWrapper>{content}</HomeownerPageWrapper>
    </DashboardLayout>
  );
}
