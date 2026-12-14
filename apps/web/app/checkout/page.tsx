import Link from 'next/link';
import { ShoppingBag } from 'lucide-react';
import type { JSX } from 'react';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { EmbeddedCheckoutComponent } from '@/components/payments/EmbeddedCheckout';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import {
  Card,
  CardContent,
  CardHeader,
  CardDescription,
  CardTitle,
} from '@/components/ui/Card';

export const metadata: Metadata = {
  title: 'Checkout | Mintenance',
  description:
    'Complete your payment securely through Stripe for maintenance services on Mintenance.',
};

interface CheckoutPageProps {
  searchParams: {
    priceId?: string;
    jobId?: string;
    bidId?: string;
    contractorId?: string;
    quantity?: string;
  };
}

/**
 * Checkout Page
 *
 * Example usage:
 * /checkout?priceId=price_1234567890
 * /checkout?priceId=price_1234567890&jobId=xxx&contractorId=yyy&quantity=2
 */
export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<CheckoutPageProps['searchParams']>;
}): Promise<JSX.Element> {
  const { priceId, jobId, bidId, contractorId, quantity } = await searchParams;

  // Server-side theme detection — same pattern used on
  // /contractor/support and /contractor/customers.
  const cookieStore = await cookies();
  const isMintEditorial =
    cookieStore.get('mintenance-theme')?.value === 'mint-editorial';

  if (!priceId) {
    return (
      <main className='mx-auto max-w-lg px-5 py-16'>
        <section className='rounded-2xl border border-emerald-950/10 bg-white p-6 shadow-sm'>
          <ShoppingBag className='mb-4 text-teal-800' aria-hidden />
          <h1 className='text-2xl font-semibold'>Choose what to pay for</h1>
          <p className='my-4 text-slate-600'>
            This checkout link is incomplete. Open the job you want to pay for,
            or choose a subscription plan.
          </p>
          <div className='flex flex-wrap gap-3'>
            <Link
              className='rounded-xl bg-teal-800 px-4 py-3 font-semibold text-white'
              href='/jobs'
            >
              View jobs
            </Link>
            <Link
              className='rounded-xl border px-4 py-3 font-semibold text-teal-800'
              href='/pricing'
            >
              View plans
            </Link>
          </div>
        </section>
      </main>
    );
  }

  if (isMintEditorial) {
    return (
      <div
        className='col'
        style={{
          gap: 20,
          maxWidth: 720,
          margin: '32px auto',
          padding: '0 16px',
        }}
      >
        <div className='col' style={{ gap: 4 }}>
          <h1 className='t-h1'>Complete your payment</h1>
          <p className='t-body'>
            Secure checkout powered by Stripe. Your card details never touch our
            servers.
          </p>
        </div>
        <ErrorBoundary>
          <div className='card card-pad'>
            <EmbeddedCheckoutComponent
              priceId={priceId}
              jobId={jobId}
              bidId={bidId}
              contractorId={contractorId}
              quantity={quantity ? parseInt(quantity, 10) : 1}
              successUrl={jobId ? `/jobs/${jobId}` : '/dashboard'}
            />
          </div>
        </ErrorBoundary>
      </div>
    );
  }

  return (
    <div className='container mx-auto p-8'>
      <ErrorBoundary>
        <Card>
          <CardHeader>
            <CardTitle>Complete Your Payment</CardTitle>
            <CardDescription>Secure checkout powered by Stripe</CardDescription>
          </CardHeader>
          <CardContent>
            <EmbeddedCheckoutComponent
              priceId={priceId}
              jobId={jobId}
              bidId={bidId}
              contractorId={contractorId}
              quantity={quantity ? parseInt(quantity, 10) : 1}
              successUrl={jobId ? `/jobs/${jobId}` : '/dashboard'}
            />
          </CardContent>
        </Card>
      </ErrorBoundary>
    </div>
  );
}
