import Stripe from 'stripe';
import {
  ensureTrialLinked,
  verifyTrialSession,
} from '../subscription/trial-fulfillment';
import { TRIAL_FLOW } from '../subscription/trial-checkout';
import { handleRefundChanged } from '@/lib/services/payment/RefundWebhookService';
import { logger } from '@mintenance/shared';
import { sendNotification } from './webhook-helpers';
import {
  handlePaymentIntentSucceeded,
  handlePaymentIntentFailed,
  handlePaymentIntentCanceled,
  handlePaymentIntentRequiresAction,
  handleChargeSucceeded,
  handleChargeFailed,
  handleChargeRefunded,
} from './payment-handlers';
import {
  handleSubscriptionUpdated,
  handleSubscriptionDeleted,
} from './subscription-handlers';
import {
  handleInvoicePaymentSucceeded,
  handleInvoicePaymentFailed,
} from './invoice-handlers';
import {
  handleAccountUpdated,
  handleCheckoutSessionCompleted,
} from './checkout-handlers';
import {
  handleDisputeCreated,
  handleDisputeUpdated,
  handleDisputeClosed,
} from './dispute-handlers';
import {
  handleSetupIntentWebhookSucceeded,
  handleSetupIntentWebhookFailed,
  handlePaymentMethodDetached,
} from './setup-intent-handlers';

/**
 * Stripe Webhook Event Handler
 *
 * Thin dispatcher that routes Stripe webhook events to domain-specific handlers.
 * Handler implementations are in separate files for maintainability:
 * - payment-handlers.ts: PaymentIntent + Charge events
 * - subscription-handlers.ts: Subscription lifecycle events
 * - invoice-handlers.ts: Invoice payment events
 * - checkout-handlers.ts: Checkout session + Account events
 * - dispute-handlers.ts: Dispute lifecycle events
 */
export class StripeWebhookEventHandler {
  private stripe: Stripe;

  constructor(stripe: Stripe) {
    this.stripe = stripe;
  }

  async handleEvent(event: Stripe.Event): Promise<void> {
    const notify = sendNotification;

    switch (event.type) {
      // Payment Intent events
      case 'payment_intent.succeeded':
        await handlePaymentIntentSucceeded(
          event.data.object as Stripe.PaymentIntent,
          notify
        );
        return;
      case 'payment_intent.payment_failed':
        await handlePaymentIntentFailed(
          event.data.object as Stripe.PaymentIntent,
          notify
        );
        return;
      case 'payment_intent.canceled':
        await handlePaymentIntentCanceled(
          event.data.object as Stripe.PaymentIntent,
          notify
        );
        return;
      case 'payment_intent.requires_action':
        await handlePaymentIntentRequiresAction(
          event.data.object as Stripe.PaymentIntent,
          notify
        );
        return;

      // Charge events
      case 'charge.succeeded':
        await handleChargeSucceeded(event.data.object as Stripe.Charge, notify);
        return;
      case 'charge.failed':
        await handleChargeFailed(event.data.object as Stripe.Charge, notify);
        return;
      case 'charge.refunded':
        await handleChargeRefunded(event.data.object as Stripe.Charge, notify);
        return;

      case 'refund.created':
      case 'refund.updated':
      case 'refund.failed':
        await handleRefundChanged(event.data.object as Stripe.Refund);
        return;

      // Subscription events
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
        await ensureTrialLinked(event.data.object as Stripe.Subscription);
        await handleSubscriptionUpdated(
          event.data.object as Stripe.Subscription,
          notify
        );
        return;
      case 'customer.subscription.deleted':
        await ensureTrialLinked(event.data.object as Stripe.Subscription);
        await handleSubscriptionDeleted(
          event.data.object as Stripe.Subscription,
          notify
        );
        return;

      // Invoice events
      case 'invoice.payment_succeeded':
        await handleInvoicePaymentSucceeded(
          event.data.object as Stripe.Invoice,
          notify
        );
        return;
      case 'invoice.payment_failed':
        await handleInvoicePaymentFailed(
          event.data.object as Stripe.Invoice,
          notify
        );
        return;

      // Account events
      case 'account.updated':
        await handleAccountUpdated(event.data.object as Stripe.Account, notify);
        return;

      // Checkout events
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        if (event.data.object.metadata?.flow === TRIAL_FLOW) {
          await verifyTrialSession(event.data.object.id);
          return;
        }
        if (event.type === 'checkout.session.async_payment_succeeded') return;
        await handleCheckoutSessionCompleted(
          event.data.object as Stripe.Checkout.Session,
          this.stripe,
          notify
        );
        return;

      // Setup Intent events (Elements flow)
      case 'setup_intent.succeeded':
        await handleSetupIntentWebhookSucceeded(
          event.data.object as Stripe.SetupIntent,
          notify
        );
        return;
      case 'setup_intent.setup_failed':
        await handleSetupIntentWebhookFailed(
          event.data.object as Stripe.SetupIntent,
          notify
        );
        return;
      case 'payment_method.detached':
        await handlePaymentMethodDetached(
          event.data.object as Stripe.PaymentMethod,
          notify
        );
        return;

      // Dispute events
      case 'charge.dispute.created':
        await handleDisputeCreated(event.data.object as Stripe.Dispute, notify);
        return;
      case 'charge.dispute.updated':
        await handleDisputeUpdated(event.data.object as Stripe.Dispute, notify);
        return;
      case 'charge.dispute.closed':
        await handleDisputeClosed(event.data.object as Stripe.Dispute, notify);
        return;

      default:
        logger.info('Unhandled webhook event type', {
          service: 'stripe-webhook',
          eventType: event.type,
        });
    }
  }
}
