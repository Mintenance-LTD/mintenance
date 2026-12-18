import { AccountBackLink } from '@/components/account/AccountBackLink';
import { CircleHelp } from 'lucide-react';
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
    <section className='mx-auto max-w-6xl'>
      <AccountBackLink
        href={from ?? dashboard}
        label={from ? 'Back to your previous page' : 'Back to dashboard'}
      />
      <h1 className='t-h1 text-3xl font-bold tracking-tight'>Account help</h1>
      <p className='mb-6 mt-2 text-sm text-slate-600'>
        Ask about a job, payment or your account. Follow your requests and
        replies here.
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
      <details className='mt-6 rounded-2xl border border-emerald-950/15 bg-white px-5'>
        <summary className='cursor-pointer py-5 font-semibold'>
          <CircleHelp
            aria-hidden
            className='inline mr-2 text-emerald-800'
            size={18}
          />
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
