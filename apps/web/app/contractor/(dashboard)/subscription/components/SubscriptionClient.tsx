'use client';
import { startSubscription } from '@/components/checkout/start-subscription';

import { useRouter } from 'next/navigation';

import React, { useEffect, useState } from 'react';
import {
  SubscriptionPlanDetails,
  Subscription,
} from '@/lib/services/subscription/SubscriptionService';
import { TrialStatus } from '@/lib/services/subscription/TrialService';
import { SubscriptionPlans } from './SubscriptionPlans';
import { TrialStatusBanner } from './TrialStatusBanner';
import { theme } from '@/lib/theme';
import { logger } from '@mintenance/shared';

import { useCSRF } from '@/lib/hooks/useCSRF';
import { Button } from '@/components/ui/Button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { CheckCircle2 } from 'lucide-react';
import { FoundingMemberCard } from './FoundingMemberCard';

interface SubscriptionClientProps {
  subscription: Subscription | null;
  trialStatus: TrialStatus | null;
  plans: SubscriptionPlanDetails[];
  contractorId: string;
  /**
   * 2026-05-28 audit-89 P1: true iff this contractor holds an
   * early_access_grants row of grant_type='max_subscription_features'.
   * Flips the page from generic trial+upsell into a founding-member
   * card. Backend fee logic (FeeCalculationService.resolveContractorTier)
   * already treats these contractors as 'enterprise' (5% per-job
   * platform fee) regardless of UI — this prop just makes the page
   * tell the truth instead of asking them to subscribe.
   */
  earlyAccess?: boolean;
}

export function SubscriptionClient({
  subscription,
  trialStatus,
  plans,
  earlyAccess = false,
}: SubscriptionClientProps) {
  const router = useRouter();
  const [currentSubscription, setCurrentSubscription] = useState(subscription);
  const [isLoading, setIsLoading] = useState(false);
  const { csrfToken, loading: csrfLoading } = useCSRF();
  // Hydration-safe theme detection — Phase-4 contractor port pattern.
  const [isMintEditorial, setIsMintEditorial] = useState(false);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    setIsMintEditorial(
      document.documentElement.dataset.theme === 'mint-editorial'
    );
  }, []);
  const [alertDialog, setAlertDialog] = useState<{
    open: boolean;
    title: string;
    message: string;
    onConfirm?: () => void;
  }>({ open: false, title: '', message: '' });
  const [cancelDialog, setCancelDialog] = useState(false);
  const [successAlert, setSuccessAlert] = useState<{
    show: boolean;
    message: string;
  }>({ show: false, message: '' });

  const handleSubscribe = async (
    planType: SubscriptionPlanDetails['planType']
  ) => {
    if (
      ['free', 'basic'].includes(planType) &&
      currentSubscription &&
      currentSubscription.amount > 0
    ) {
      setCancelDialog(true);
      return;
    }
    if (!csrfToken) {
      setAlertDialog({
        open: true,
        title: 'Security Error',
        message: 'Security token not available. Please refresh the page.',
      });
      return;
    }

    setIsLoading(true);
    try {
      const response = await startSubscription({
        method: 'POST',
        headers: {
          'x-checkout-client': 'web',
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken,
        },
        credentials: 'same-origin',
        body: JSON.stringify({ planType }),
      });
      if (!response) return;

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to create subscription');
      }

      if (data.requiresPayment) {
        if (!data.subscriptionId)
          throw new Error('Please review your subscription before retrying.');
        router.push(
          '/contractor/subscription/checkout?ref=' +
            encodeURIComponent(data.subscriptionId)
        );
        return;
      } else {
        // Refresh subscription status
        const statusResponse = await fetch('/api/subscriptions/status');
        const statusData = await statusResponse.json();
        setCurrentSubscription(statusData.subscription);

        // Show success message
        if (data.isUpgrade) {
          setSuccessAlert({
            show: true,
            message: `Successfully ${planType === currentSubscription?.planType ? 'updated' : 'upgraded'} to ${planType} plan!`,
          });
        } else {
          setSuccessAlert({
            show: true,
            message: 'Subscription created successfully!',
          });
        }
        setTimeout(() => setSuccessAlert({ show: false, message: '' }), 5000);
      }
    } catch (error) {
      logger.error('Error subscribing:', error);
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to create subscription. Please try again.';
      setAlertDialog({
        open: true,
        title: 'Error',
        message: errorMessage,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancel = async () => {
    if (!currentSubscription) return;
    setCancelDialog(true);
  };

  const confirmCancel = async () => {
    if (!currentSubscription) return;

    if (!csrfToken) {
      setCancelDialog(false);
      setAlertDialog({
        open: true,
        title: 'Security Error',
        message: 'Security token not available. Please refresh the page.',
      });
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch('/api/subscriptions/cancel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken,
        },
        credentials: 'same-origin',
        body: JSON.stringify({ cancelAtPeriodEnd: true }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to cancel subscription');
      }

      // Refresh subscription status
      const statusResponse = await fetch('/api/subscriptions/status');
      const statusData = await statusResponse.json();
      setCurrentSubscription(statusData.subscription);
      setCancelDialog(false);
      setSuccessAlert({
        show: true,
        message: 'Subscription cancellation scheduled successfully.',
      });
      setTimeout(() => setSuccessAlert({ show: false, message: '' }), 5000);
    } catch (error) {
      logger.error('Error canceling subscription:', error);
      setCancelDialog(false);
      setAlertDialog({
        open: true,
        title: 'Error',
        message: 'Failed to cancel subscription. Please try again.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      style={{
        padding: theme.spacing[8],
        maxWidth: '1200px',
        margin: '0 auto',
      }}
    >
      {isMintEditorial ? (
        <div className='col' style={{ gap: 4, marginBottom: 24 }}>
          <h1 className='t-h1'>Subscription & billing</h1>
          <p className='t-body'>
            Manage your plan, payment method, and billing history. Switch tiers
            any time — pro-rated within the current cycle.
          </p>
        </div>
      ) : (
        <div style={{ marginBottom: theme.spacing[8] }}>
          <h1
            style={{
              fontSize: theme.typography.fontSize['3xl'],
              fontWeight: theme.typography.fontWeight.bold,
              color: theme.colors.textPrimary,
              marginBottom: theme.spacing[2],
            }}
          >
            Subscription & Billing
          </h1>
          <p
            style={{
              fontSize: theme.typography.fontSize.base,
              color: theme.colors.textSecondary,
            }}
          >
            Manage your subscription plan and billing preferences
          </p>
        </div>
      )}

      {/* 2026-05-28 audit-89 P1: founding-member card replaces the
          trial countdown + plan picker for early-access contractors.
          They have a permanent grant (no monthly subscription, 5%
          per-job platform fee) so the generic "Your trial expires
          in N days / Subscribe Now" UX was just wrong. */}
      {earlyAccess && <FoundingMemberCard />}
      <p className='text-sm text-gray-600 mt-4'>
        Platform fees have a £0.50 minimum per payment, capped at the payment
        amount. Mintenance pays Stripe processing fees; these are not an
        additional deduction from your entitlement.
      </p>

      {/* Trial Status Banner — suppressed for early-access contractors
          who have a permanent grant rather than a time-limited trial. */}
      {!earlyAccess && trialStatus && trialStatus.isTrialActive && (
        <TrialStatusBanner
          daysRemaining={trialStatus.daysRemaining}
          trialEndsAt={trialStatus.trialEndsAt}
        />
      )}

      {/* Success Alert */}
      {successAlert.show && (
        <Alert className='mb-4 border-green-200 bg-green-50'>
          <CheckCircle2 className='h-4 w-4 text-green-600' />
          <AlertTitle className='text-green-800'>Success</AlertTitle>
          <AlertDescription className='text-green-700'>
            {successAlert.message}
          </AlertDescription>
        </Alert>
      )}

      {/* Current Subscription — only render card + cancel UI for paid plans */}
      {currentSubscription &&
        ['incomplete', 'unpaid'].includes(currentSubscription.status) && (
          <p>
            <a
              href={
                '/contractor/subscription/checkout?ref=' +
                encodeURIComponent(currentSubscription.id)
              }
            >
              Review invoice and resume checkout
            </a>
          </p>
        )}
      {currentSubscription &&
        !['incomplete', 'unpaid'].includes(currentSubscription.status) &&
        currentSubscription.planType !== 'basic' &&
        currentSubscription.amount > 0 && (
          <div
            style={{
              backgroundColor: theme.colors.surface,
              borderRadius: theme.borderRadius.xl,
              padding: theme.spacing[6],
              marginBottom: theme.spacing[6],
              border: `1px solid ${theme.colors.border}`,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: theme.spacing[4],
              }}
            >
              <div>
                <h2
                  style={{
                    fontSize: theme.typography.fontSize.xl,
                    fontWeight: theme.typography.fontWeight.bold,
                    color: theme.colors.textPrimary,
                    marginBottom: theme.spacing[1],
                  }}
                >
                  Current Plan: {currentSubscription.planName}
                </h2>
                <p
                  style={{
                    fontSize: theme.typography.fontSize.base,
                    color: theme.colors.textSecondary,
                  }}
                >
                  {formatCurrency(currentSubscription.amount)}
                  {currentSubscription.billingCycle === 'yearly'
                    ? '/year'
                    : currentSubscription.billingCycle === 'monthly'
                      ? '/month'
                      : ''}
                </p>
              </div>
              <div
                style={{
                  padding: `${theme.spacing[2]} ${theme.spacing[4]}`,
                  backgroundColor:
                    currentSubscription.status === 'active'
                      ? theme.colors.success + '20'
                      : theme.colors.warning + '20',
                  borderRadius: theme.borderRadius.full,
                  fontSize: theme.typography.fontSize.sm,
                  fontWeight: theme.typography.fontWeight.semibold,
                  color:
                    currentSubscription.status === 'active'
                      ? theme.colors.success
                      : theme.colors.warning,
                }}
              >
                {currentSubscription.status.charAt(0).toUpperCase() +
                  currentSubscription.status.slice(1)}
              </div>
            </div>

            {currentSubscription.currentPeriodEnd && (
              <p
                style={{
                  fontSize: theme.typography.fontSize.sm,
                  color: theme.colors.textSecondary,
                  marginBottom: theme.spacing[4],
                }}
              >
                {currentSubscription.cancelAtPeriodEnd
                  ? 'Access ends'
                  : currentSubscription.status === 'active'
                    ? 'Next billing date'
                    : 'Period ends'}{' '}
                {new Date(
                  currentSubscription.currentPeriodEnd
                ).toLocaleDateString('en-GB')}
              </p>
            )}

            {currentSubscription.cancelAtPeriodEnd && (
              <div
                style={{
                  padding: theme.spacing[3],
                  backgroundColor: theme.colors.warning + '20',
                  borderRadius: theme.borderRadius.md,
                  marginBottom: theme.spacing[4],
                }}
              >
                <p
                  style={{
                    fontSize: theme.typography.fontSize.sm,
                    color: theme.colors.warning,
                  }}
                >
                  Your subscription will be cancelled at the end of the current
                  billing period.
                </p>
              </div>
            )}

            <Button
              variant='destructive'
              onClick={handleCancel}
              disabled={isLoading || currentSubscription.cancelAtPeriodEnd}
            >
              {currentSubscription.cancelAtPeriodEnd
                ? 'Cancellation Scheduled'
                : 'Cancel Subscription'}
            </Button>
          </div>
        )}

      {/* Subscription Plans — hidden for early-access contractors.
          They already have the top-tier feature set via grant and
          don't need to subscribe; showing them the Basic / Business /
          Professional cards (with "Subscribe Now" CTAs that would
          create a Stripe row they don't owe) is misleading and would
          accept money the platform shouldn't collect from them. */}
      {!earlyAccess && (
        <SubscriptionPlans
          plans={plans}
          currentPlan={currentSubscription?.planType}
          onSubscribe={handleSubscribe}
          isLoading={isLoading || csrfLoading}
        />
      )}

      {/* Alert Dialog */}
      <AlertDialog
        open={alertDialog.open}
        onOpenChange={(open: boolean) =>
          setAlertDialog({ ...alertDialog, open })
        }
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{alertDialog.title}</AlertDialogTitle>
            <AlertDialogDescription>
              {alertDialog.message}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() =>
                setAlertDialog({ open: false, title: '', message: '' })
              }
            >
              OK
            </AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Cancel Subscription Confirmation Dialog */}
      <AlertDialog
        open={cancelDialog}
        onOpenChange={(open: boolean) => setCancelDialog(open)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel Subscription</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to cancel your subscription? You will lose
              access when the current period ends.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setCancelDialog(false)}>
              Keep Subscription
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmCancel}
              className='bg-destructive text-destructive-foreground hover:bg-destructive/90'
            >
              Cancel Subscription
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
  }).format(amount);
}
