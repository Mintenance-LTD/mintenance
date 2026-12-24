'use client';

import { useEffect, useState } from 'react';
import {
  subscriptionCheckoutSchema,
  type SubscriptionCheckout as Details,
} from '@mintenance/api-contracts';
import { SubscriptionCheckoutClient } from './SubscriptionCheckoutClient';

export function SubscriptionCheckout({
  reference,
  role,
}: {
  reference: string;
  role: 'homeowner' | 'contractor';
}) {
  const [details, setDetails] = useState<Details | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    fetch('/api/subscriptions/checkout?ref=' + encodeURIComponent(reference), {
      cache: 'no-store',
      credentials: 'same-origin',
      signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Checkout unavailable');
        const result = subscriptionCheckoutSchema.parse(await response.json());
        if (!signal.aborted) setDetails(result);
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [reference]);
  const path = '/' + role + '/subscription';
  if (failed)
    return (
      <p role='alert'>
        We couldn’t verify this invoice.{' '}
        <a href={path}>Review your subscription</a> before retrying.
      </p>
    );
  if (!details) return <p role='status'>Checking your invoice…</p>;
  return (
    <SubscriptionCheckoutClient
      {...details}
      key={details.invoiceId}
      returnUrl={window.location.origin + path + '?success=true'}
      successRedirectPath={path + '?success=true'}
    />
  );
}
