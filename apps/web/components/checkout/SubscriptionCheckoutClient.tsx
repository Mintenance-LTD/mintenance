'use client';

import React, { useEffect, useState } from 'react';
import { loadStripe } from '@stripe/stripe-js';
import {
  Elements,
  PaymentElement,
  useStripe,
  useElements,
} from '@stripe/react-stripe-js';
import { useRouter } from 'next/navigation';
import { theme } from '@/lib/theme';
import { Button } from '@/components/ui/Button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle, Loader2 } from 'lucide-react';

// Initialize Stripe - will be set in component after mount
let stripePromise: ReturnType<typeof loadStripe> | null = null;

const getStripe = () => {
  if (!stripePromise) {
    const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
    if (!publishableKey) {
      throw new Error('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY is not set');
    }
    stripePromise = loadStripe(publishableKey);
  }
  return stripePromise;
};

import type { SubscriptionCheckout } from '@mintenance/api-contracts';

type SubscriptionCheckoutClientProps = SubscriptionCheckout & {
  returnUrl: string;
  successRedirectPath: string;
};
const money = (pence: number) =>
  new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
  }).format(pence / 100);

function CheckoutForm({
  plan,
  interval,
  duePence,
  taxPence,
  recurringPence,
  renewsAt,
  adjustment,
  returnUrl,
  successRedirectPath,
}: SubscriptionCheckoutClientProps) {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 2026-05-13 polish pass: editorial card shell + canonical typography
  // when the cookie is set. Stripe <PaymentElement> internals stay
  // unchanged — they read fine on either theme.
  const [isMintEditorial, setIsMintEditorial] = useState(false);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    setIsMintEditorial(
      document.documentElement.dataset.theme === 'mint-editorial'
    );
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!stripe || !elements || isProcessing) {
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      const { error: submitError } = await elements.submit();
      if (submitError) {
        setError(submitError.message || 'An error occurred');
        setIsProcessing(false);
        return;
      }

      const { error: confirmError, paymentIntent } =
        await stripe.confirmPayment({
          elements,
          confirmParams: {
            return_url: returnUrl,
          },
          redirect: 'if_required',
        });

      if (confirmError) {
        setError(confirmError.message || 'Payment failed. Please try again.');
        setIsProcessing(false);
      } else if (paymentIntent?.status === 'succeeded') {
        // Payment succeeded, redirect to subscription page
        router.push(successRedirectPath);
      } else {
        setError(
          paymentIntent?.status === 'processing'
            ? 'Your payment is processing. Your plan will activate once payment is confirmed.'
            : 'Payment has not completed. Please try again.'
        );
        setIsProcessing(false);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'An unexpected error occurred'
      );
      setIsProcessing(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      style={{ maxWidth: '600px', margin: '0 auto' }}
    >
      <div
        className={isMintEditorial ? 'card card-pad' : undefined}
        style={
          isMintEditorial
            ? { marginBottom: theme.spacing[6] }
            : {
                backgroundColor: theme.colors.surface,
                borderRadius: theme.borderRadius.xl,
                padding: theme.spacing[6],
                border: `1px solid ${theme.colors.border}`,
                marginBottom: theme.spacing[6],
              }
        }
      >
        <h1 className='t-h2'>{plan} subscription</h1>
        <p>
          Due now <strong>{money(duePence)}</strong>. Tax on this invoice{' '}
          {money(taxPence)}.
        </p>
        {adjustment && (
          <p>This invoice includes the adjustment for changing your plan.</p>
        )}
        <p>
          Renews automatically at {money(recurringPence)} per {interval} from{' '}
          {new Date(renewsAt * 1000).toLocaleDateString('en-GB', {
            dateStyle: 'long',
            timeZone: 'Europe/London',
          })}
          . Cancel renewal in subscription settings before this date to stop the
          next charge.
        </p>
        {interval === 'year' && (
          <p>
            Annual plans include a 30-day money-back guarantee. Request a refund
            through <a href='/support'>Support</a>.
          </p>
        )}
        <p>
          <a href='/terms' target='_blank' rel='noopener noreferrer'>
            Read the customer terms and cancellation rights
          </a>
        </p>
        <div style={{ marginBottom: theme.spacing[6] }}>
          <PaymentElement />
        </div>

        {error && (
          <Alert variant='destructive' className='mb-4'>
            <AlertCircle className='h-4 w-4' />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <Button
          type='submit'
          disabled={!stripe || !elements || isProcessing}
          variant='primary'
          fullWidth
          leftIcon={
            isProcessing ? (
              <Loader2 className='h-4 w-4 animate-spin' />
            ) : undefined
          }
        >
          {isProcessing
            ? 'Processing...'
            : `Pay ${money(duePence)} and subscribe`}
        </Button>

        <p
          style={{
            fontSize: theme.typography.fontSize.xs,
            color: theme.colors.textTertiary,
            marginTop: theme.spacing[4],
            textAlign: 'center',
          }}
        >
          Stripe processes your payment. Cancelling renewal does not request a
          refund.
        </p>
      </div>
    </form>
  );
}

export function SubscriptionCheckoutClient(
  props: SubscriptionCheckoutClientProps
) {
  const { clientSecret } = props;
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || !clientSecret) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <div
            style={{
              width: 32,
              height: 32,
              border: '4px solid #d1d5db',
              borderTopColor: '#4b5563',
              borderRadius: '50%',
              animation: 'spin 1s linear infinite',
            }}
          />
        </div>
      </div>
    );
  }

  const options = {
    clientSecret,
    appearance: {
      theme: 'stripe' as const,
    },
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        padding: theme.spacing[8],
        backgroundColor: theme.colors.backgroundSecondary,
      }}
    >
      <Elements stripe={getStripe()} options={options}>
        <CheckoutForm {...props} />
      </Elements>
    </div>
  );
}
