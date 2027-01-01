import Stripe from 'stripe';
import { logger } from '@mintenance/shared';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { getInvoiceSubscriptionId, stripe } from '@/lib/stripe';
import { syncHomeownerProviderState } from '../subscription/homeowner-provider-state';
import { syncContractorProviderState } from '../subscription/contractor-provider-state';
import type { SendNotificationFn } from './webhook-helpers';

/**
 * Invoice events can arrive after a retry, plan replacement or cancellation.
 * Use Stripe's latest state and the same atomic role-specific sync as subscription
 * events. Older subscriptions without a local reference still use legacy handling.
 */
async function syncInvoiceSubscription(
  subscriptionId: string,
  customer: string,
  user: { id: string; role: string }
) {
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  if (!sub.metadata?.dbSubscriptionId) return null;
  const owner =
    typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  if (owner !== customer || !['contractor', 'homeowner'].includes(user.role)) {
    throw new Error('Invoice subscription customer mismatch');
  }
  const state =
    user.role === 'contractor'
      ? await syncContractorProviderState(sub, user.id)
      : await syncHomeownerProviderState(sub, user.id);
  const latest =
    typeof sub.latest_invoice === 'string'
      ? sub.latest_invoice
      : sub.latest_invoice?.id;
  return { ...state, latest };
}

/**
 * Invoice payment succeeded — record payment, reactivate past_due subscriptions.
 */
export async function handleInvoicePaymentSucceeded(
  invoice: Stripe.Invoice,
  sendNotification: SendNotificationFn
): Promise<void> {
  logger.info('Invoice payment succeeded webhook received', {
    service: 'stripe-webhook',
    invoiceId: invoice.id,
  });

  try {
    const customerId =
      typeof invoice.customer === 'string'
        ? invoice.customer
        : invoice.customer?.id;

    if (!customerId) {
      logger.warn('Invoice missing customer ID', {
        service: 'stripe-webhook',
        invoiceId: invoice.id,
      });
      return;
    }

    const { data: user, error: userError } = await serverSupabase
      .from('profiles')
      .select('id, role, subscription_status')
      .eq('stripe_customer_id', customerId)
      .single();

    if (userError) {
      logger.error('Failed to load invoice customer profile', userError, {
        service: 'stripe-webhook',
        invoiceId: invoice.id,
        customerId,
      });
      throw new Error('Failed to load invoice customer profile');
    }

    if (!user) {
      logger.warn('User not found for invoice customer', {
        service: 'stripe-webhook',
        invoiceId: invoice.id,
        customerId,
      });
      return;
    }

    // Version-tolerant: the webhook endpoint's dashboard-pinned api_version
    // decides whether the payload carries invoice.subscription (pre-basil)
    // or invoice.parent.subscription_details (2025-03-31.basil and later).
    const subscriptionId = getInvoiceSubscriptionId(invoice);

    // Record in invoice_payments table
    const { error: invoiceRecordError } = await serverSupabase
      .from('invoice_payments')
      .upsert(
        {
          invoice_id: invoice.id,
          user_id: user.id,
          subscription_id: subscriptionId || null,
          amount_paid: invoice.amount_paid,
          amount_due: invoice.amount_due,
          currency: invoice.currency,
          status: 'paid',
          paid_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'invoice_id' }
      );

    if (invoiceRecordError) {
      logger.error('Failed to record invoice payment', invoiceRecordError, {
        service: 'stripe-webhook',
        invoiceId: invoice.id,
      });
      throw new Error('Failed to persist invoice payment');
    }

    // A trial's initial £0 receipt may precede the verified checkout.
    // It is never proof of a paid renewal or of a card on file.
    if (!subscriptionId || invoice.amount_paid <= 0) return;
    const state = await syncInvoiceSubscription(
      subscriptionId,
      customerId,
      user
    );
    if (
      state &&
      (!state.isCurrent ||
        state.status !== 'active' ||
        state.latest !== invoice.id)
    )
      return;
    if (user.subscription_status === 'past_due') {
      if (!state) {
        const { error: profileUpdateError } = await serverSupabase
          .from('profiles')
          .update({
            subscription_status: 'active',
            updated_at: new Date().toISOString(),
          })
          .eq('id', user.id);

        if (profileUpdateError) {
          logger.error(
            'Failed to reactivate profile subscription',
            profileUpdateError,
            {
              service: 'stripe-webhook',
              userId: user.id,
              invoiceId: invoice.id,
            }
          );
          throw new Error('Failed to persist subscription reactivation');
        }
      }
      await sendNotification(
        user.id,
        'Subscription Reactivated',
        'Your subscription payment has been processed successfully. Your account is now fully active.',
        'subscription_reactivated'
      );
    }

    logger.info('Invoice payment processed', {
      service: 'stripe-webhook',
      invoiceId: invoice.id,
      userId: user.id,
      amount: invoice.amount_paid,
    });
  } catch (error) {
    logger.error('Error in handleInvoicePaymentSucceeded', error, {
      service: 'stripe-webhook',
    });
    throw error;
  }
}

/**
 * Invoice payment failed — record failure, update subscription status, notify user.
 */
export async function handleInvoicePaymentFailed(
  invoice: Stripe.Invoice,
  sendNotification: SendNotificationFn
): Promise<void> {
  logger.info('Invoice payment failed webhook received', {
    service: 'stripe-webhook',
    invoiceId: invoice.id,
  });

  try {
    const customerId =
      typeof invoice.customer === 'string'
        ? invoice.customer
        : invoice.customer?.id;

    if (!customerId) {
      logger.warn('Invoice missing customer ID', {
        service: 'stripe-webhook',
        invoiceId: invoice.id,
      });
      return;
    }

    const { data: user, error: userError } = await serverSupabase
      .from('profiles')
      .select('id, email, role')
      .eq('stripe_customer_id', customerId)
      .single();

    if (userError) {
      logger.error(
        'Failed to load failed-invoice customer profile',
        userError,
        {
          service: 'stripe-webhook',
          invoiceId: invoice.id,
          customerId,
        }
      );
      throw new Error('Failed to load failed-invoice customer profile');
    }

    if (!user) {
      logger.warn('User not found for invoice customer', {
        service: 'stripe-webhook',
        invoiceId: invoice.id,
        customerId,
      });
      return;
    }

    // Version-tolerant reader — see handleInvoicePaymentSucceeded. If this
    // returns null on a subscription invoice the past_due demotion below is
    // skipped, so it must handle every payload shape the endpoint can send.
    const subscriptionId = getInvoiceSubscriptionId(invoice);

    const state = subscriptionId
      ? await syncInvoiceSubscription(subscriptionId, customerId, user)
      : null;
    // Do not overwrite a recovered invoice, or tell a former subscriber to pay.
    if (
      state &&
      (!state.isCurrent ||
        state.latest !== invoice.id ||
        !['past_due', 'unpaid', 'incomplete'].includes(state.status))
    )
      return;

    // Record failed payment in invoice_payments
    const { error: failedInvoiceRecordError } = await serverSupabase
      .from('invoice_payments')
      .upsert(
        {
          invoice_id: invoice.id,
          user_id: user.id,
          subscription_id: subscriptionId || null,
          amount_paid: 0,
          amount_due: invoice.amount_due,
          currency: invoice.currency,
          status: 'failed',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'invoice_id' }
      );

    if (failedInvoiceRecordError) {
      logger.error(
        'Failed to record invoice payment failure',
        failedInvoiceRecordError,
        {
          service: 'stripe-webhook',
          invoiceId: invoice.id,
        }
      );
      throw new Error('Failed to persist failed invoice payment');
    }

    // Update subscription status to past_due
    if (subscriptionId && !state) {
      const { error: profileUpdateError } = await serverSupabase
        .from('profiles')
        .update({
          subscription_status: 'past_due',
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id);

      if (profileUpdateError) {
        logger.error(
          'Failed to mark profile subscription past_due',
          profileUpdateError,
          {
            service: 'stripe-webhook',
            userId: user.id,
            invoiceId: invoice.id,
            subscriptionId,
          }
        );
        throw new Error('Failed to persist past_due subscription status');
      }

      if (user.role === 'contractor') {
        // Mark the contractor_subscriptions row past_due so tier
        // resolution (status IN ('active','trial')) stops granting the
        // discounted fee rate while payment is delinquent. Replaces a
        // write to the retired contractor_profiles shadow table.
        const { error: csError } = await serverSupabase
          .from('contractor_subscriptions')
          .update({
            status: 'past_due',
            updated_at: new Date().toISOString(),
          })
          .eq('stripe_subscription_id', subscriptionId)
          .in('status', ['active', 'trial', 'past_due']);

        if (csError) {
          logger.error(
            'Failed to mark contractor_subscriptions past_due',
            csError,
            {
              service: 'stripe-webhook',
              userId: user.id,
              subscriptionId,
            }
          );
          throw new Error('Failed to persist contractor past_due status');
        }
      }
    }

    // Send in-app notification
    await sendNotification(
      user.id,
      'Payment Failed',
      'We were unable to process your subscription payment. Please update your payment method to continue your subscription.',
      'invoice_payment_failed'
    );

    logger.warn('Invoice payment failed', {
      service: 'stripe-webhook',
      invoiceId: invoice.id,
      userId: user.id,
      amount: invoice.amount_due,
    });

    // Send email notification
    try {
      const { EmailService } = await import('@/lib/email-service');
      const baseUrl =
        process.env.NEXT_PUBLIC_APP_URL || 'https://mintenance.com';

      await EmailService.sendEmail({
        to: user.email,
        subject: 'Payment Failed - Action Required',
        html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #EF4444;">Payment Failed</h2>
          <p>We were unable to process your payment for invoice ${invoice.id}.</p>
          <p><strong>Amount:</strong> £${(invoice.amount_due / 100).toFixed(2)}</p>
          <p>Please update your payment method to continue your subscription.</p>
          <a href="${baseUrl}/settings/payment-methods" style="display: inline-block; margin-top: 20px; padding: 12px 24px; background-color: #3B82F6; color: white; text-decoration: none; border-radius: 6px;">
            Update Payment Method
          </a>
        </div>
      `,
        text: `Payment Failed\n\nWe were unable to process your payment for invoice ${invoice.id}.\nAmount: £${(invoice.amount_due / 100).toFixed(2)}\n\nPlease update your payment method at ${baseUrl}/settings/payment-methods`,
      });
    } catch (emailError) {
      logger.error('Failed to send payment failure email', emailError, {
        service: 'stripe-webhook',
        invoiceId: invoice.id,
        userId: user.id,
      });
    }
  } catch (error) {
    logger.error('Error in handleInvoicePaymentFailed', error, {
      service: 'stripe-webhook',
    });
    throw error;
  }
}
