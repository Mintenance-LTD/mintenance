import { redirect } from 'next/navigation';
import { getCurrentUserFromCookies } from '@/lib/auth';
import { SubscriptionService } from '@/lib/services/subscription/SubscriptionService';
import { getEarlyAccessEntitlement } from '@/lib/subscription/early-access';
import { ContractorPageWrapper } from '@/app/contractor/components/ContractorPageWrapper';
import { SubscriptionClient } from './components/SubscriptionClient';

export default async function ContractorSubscriptionPage() {
  const user = await getCurrentUserFromCookies();

  if (!user) {
    redirect('/login?redirect=/contractor/subscription');
  }

  if (user.role !== 'contractor') {
    redirect('/pricing');
  }

  // Trial and renewal details come from the same subscription record.
  const [subscription, plans, earlyAccess] = await Promise.all([
    SubscriptionService.getContractorSubscription(user.id),
    SubscriptionService.getAvailablePlans(),
    getEarlyAccessEntitlement(user.id),
  ]);

  const isEarlyAccessContractor =
    earlyAccess.eligible && earlyAccess.role === 'contractor';

  return (
    <ContractorPageWrapper>
      <SubscriptionClient
        subscription={subscription}
        plans={plans}
        contractorId={user.id}
        earlyAccess={isEarlyAccessContractor}
      />
    </ContractorPageWrapper>
  );
}
