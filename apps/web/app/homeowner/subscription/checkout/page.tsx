import { getCurrentUserFromCookies } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { SubscriptionCheckout } from '@/components/checkout/SubscriptionCheckout';
import { subscriptionReference } from '@mintenance/api-contracts';

export const metadata = {
  title: 'Complete Homeowner Premium | Mintenance',
  description: 'Complete your homeowner premium subscription payment',
};

export default async function HomeownerSubscriptionCheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const user = await getCurrentUserFromCookies();
  if (!user || user.role !== 'homeowner') redirect('/login');
  const ref = subscriptionReference.safeParse((await searchParams).ref);
  if (!ref.success) redirect('/homeowner/subscription');
  return (
    <SubscriptionCheckout
      key={ref.data}
      reference={ref.data}
      role='homeowner'
    />
  );
}
