import { AccountBackLink } from '@/components/account/AccountBackLink';
import { ContractorAccountShell } from '@/app/contractor/components/ContractorAccountShell';
import { getCurrentUserFromCookies } from '@/lib/auth';
import type { Metadata } from 'next';
import { HomeownerPageWrapper } from '@/app/dashboard/components/HomeownerPageWrapper';
import { NotificationPreferencesForm } from './components/NotificationPreferencesForm';

export const metadata: Metadata = {
  title: 'Notification settings | Mintenance',
};

export default async function NotificationSettingsPage() {
  const user = await getCurrentUserFromCookies();
  const contractor = user?.role === 'contractor';
  const content = (
    <div className='mx-auto max-w-5xl'>
      <AccountBackLink
        href={contractor ? '/contractor/settings' : '/settings'}
        label='Back to settings'
      />
      <header className='mb-8'>
        <h1 className='t-h1 text-3xl font-bold text-gray-900'>
          Notification settings
        </h1>
        <p className='text-sm text-gray-500 mt-1'>
          Choose how and when Mintenance reaches you.
        </p>
      </header>
      <NotificationPreferencesForm role={user?.role} />
    </div>
  );
  if (user && contractor)
    return (
      <ContractorAccountShell authUser={user}>{content}</ContractorAccountShell>
    );
  return <HomeownerPageWrapper>{content}</HomeownerPageWrapper>;
}
