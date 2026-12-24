import { getCurrentUserFromCookies } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { SubscriptionCheckout } from '@/components/checkout/SubscriptionCheckout';
import { subscriptionReference } from '@mintenance/api-contracts';

export const metadata = {
  title: 'Complete Subscription | Mintenance',
  description: 'Complete your subscription payment',
};

export default async function SubscriptionCheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const user = await getCurrentUserFromCookies();
  if (!user || user.role !== 'contractor') redirect('/login');
  const ref = subscriptionReference.safeParse((await searchParams).ref);
  if (!ref.success) redirect('/contractor/subscription');
  return (
    <SubscriptionCheckout
      key={ref.data}
      reference={ref.data}
      role='contractor'
    />
  );
}
