'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { fetchCurrentUser } from '@/lib/auth-client';
import { logger } from '@mintenance/shared';
import dynamic from 'next/dynamic';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { ErrorView } from '@/components/ui/ErrorView';
import type { JobFundingAgreement } from '@mintenance/api-contracts';
import { JobService } from '@/lib/services/JobService';
import { HomeownerPageWrapper } from '@/app/dashboard/components/HomeownerPageWrapper';
import type { Job, User } from '@mintenance/types';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import toast from 'react-hot-toast';
import {
  MapPin,
  ChevronLeft,
  ShieldCheck,
  Lock,
  CreditCard,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Banknote,
  Receipt,
  Building2,
  Wallet,
} from 'lucide-react';

// Only request Stripe.js when an authorised payer can actually pay.
const PaymentForm = dynamic(
  () => import('@/components/payments/PaymentForm').then((m) => m.PaymentForm),
  { loading: () => <LoadingSpinner message='Loading secure payment…' /> }
);

interface PaymentDetails {
  agreement: JobFundingAgreement;
  platformFee: number;
  stripeFee: number;
  totalAmount: number;
  contractorPayout: number;
}

function JobPaymentPageContent() {
  const router = useRouter();
  const params = useParams();
  const jobId = params?.id as string;

  const [user, setUser] = useState<User | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [paymentDetails, setPaymentDetails] = useState<PaymentDetails | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const loadJobDetails = useCallback(async () => {
    try {
      setLoading(true);
      setPaymentDetails(null);
      setError(null);
      setPaymentError(null);

      // AUDIT_PUNCH_LIST P2 #67 (A-P2-5) — was 4 sequential awaits
      // (user → job → contract → payment-details). Each request is a
      // separate authenticated GET, so server-side checks block any
      // info leak; we can safely fire them in parallel and let the
      // server reject if the caller isn't authorized. Drops first
      // paint by ~3 RTTs.
      const [currentUser, jobData, contractRes, paymentDetailsResponse] =
        await Promise.all([
          fetchCurrentUser(),
          JobService.getJobById(jobId),
          fetch(`/api/contracts?job_id=${jobId}`),
          fetch(`/api/jobs/${jobId}/payment-details`),
        ]);

      if (!currentUser) {
        router.push('/login');
        return;
      }

      setUser(currentUser);

      if (!jobData) {
        setError('Job not found');
        return;
      }

      const typedJobData = jobData as Job;
      const isJobOwner =
        typedJobData.homeownerId === currentUser.id ||
        typedJobData.homeowner_id === currentUser.id;
      const isDesignatedPayer =
        typedJobData.payer_user_id === currentUser.id ||
        typedJobData.payerUserId === currentUser.id;

      if (
        currentUser.role !== 'homeowner' ||
        (!isJobOwner && !isDesignatedPayer)
      ) {
        setError(
          'Only the job owner or designated payer can make payments for this job'
        );
        router.push(`/jobs/${jobId}`);
        return;
      }

      const normalized: Job = {
        id: typedJobData.id,
        title: typedJobData.title ?? '',
        description: typedJobData.description ?? '',
        location: typedJobData.location ?? '',
        homeowner_id:
          typedJobData.homeowner_id ?? typedJobData.homeownerId ?? '',
        contractor_id:
          typedJobData.contractor_id ?? typedJobData.contractorId ?? undefined,
        status: typedJobData.status ?? 'posted',
        budget: typedJobData.budget ?? 0,
        created_at:
          typedJobData.created_at ??
          typedJobData.createdAt ??
          new Date().toISOString(),
        updated_at:
          typedJobData.updated_at ??
          typedJobData.updatedAt ??
          new Date().toISOString(),
        category: typedJobData.category ?? undefined,
        priority: typedJobData.priority ?? undefined,
        photos: typedJobData.photos ?? [],
      };

      setJob(normalized);

      let acceptedId: string | undefined;
      if (contractRes.ok) {
        const contractData = await contractRes.json();
        const contract = contractData.contracts?.find(
          (row: { status: string; job_id: string }) =>
            row.status === 'accepted' && row.job_id === jobId
        );
        if (contract?.cancellation_requested_at) {
          setError(
            'Payment paused while support reviews your cancellation notice.'
          );
          return;
        }
        acceptedId = contract?.id;
        if (!acceptedId) {
          setError(
            'Contract must be signed by both parties before making payment'
          );
          return;
        }
      } else {
        setError('Unable to verify contract status. Please try again.');
        return;
      }

      if (paymentDetailsResponse.ok) {
        const detailsData = await paymentDetailsResponse.json();
        const { jobFundingAgreementSchema } =
          await import('@mintenance/api-contracts');
        const agreement = jobFundingAgreementSchema.safeParse(
          detailsData.agreement
        );
        const fees = detailsData.fees;
        if (
          !agreement.success ||
          agreement.data.contractId !== acceptedId ||
          detailsData.job?.id !== jobId ||
          !fees ||
          ![
            fees.totalAmount,
            fees.contractorPayout,
            fees.platformFee,
            fees.stripeFee,
          ].every((amount) => Number.isFinite(amount) && amount >= 0) ||
          Math.round(fees.totalAmount * 100) !== agreement.data.grossMinor
        ) {
          setError(
            'The signed payment amount is unavailable. Refresh or contact support.'
          );
          return;
        }
        setPaymentDetails({
          agreement: agreement.data,
          platformFee: detailsData.fees.platformFee,
          stripeFee: detailsData.fees.stripeFee,
          totalAmount: detailsData.fees.totalAmount,
          contractorPayout: detailsData.fees.contractorPayout,
        });
      } else {
        logger.error('Failed to fetch payment details from server');
        setError('Failed to calculate payment details');
        return;
      }
    } catch (err) {
      logger.error('Error loading job details:', err);
      setError('Failed to load job details');
    } finally {
      setLoading(false);
    }
  }, [jobId, router]);

  useEffect(() => {
    if (jobId) void loadJobDetails();
  }, [jobId, loadJobDetails]);

  const handlePaymentSuccess = async (_paymentIntentId: string) => {
    toast.success(
      'Payment received. Check your payment status before starting work.',
      {
        duration: 5000,
        position: 'top-center',
      }
    );

    setTimeout(() => {
      router.push('/payments');
    }, 1500);
  };

  const handlePaymentError = (errorMsg: string) => {
    setPaymentError(errorMsg || null);
  };

  const handleCancel = () => {
    router.push(job ? `/jobs/${job.id}` : '/jobs');
  };

  if (loading) {
    return <LoadingSpinner fullScreen message='Loading payment details...' />;
  }

  if (!user && !error) {
    return <LoadingSpinner fullScreen message='Redirecting to login...' />;
  }

  if (error || !job || !user) {
    return (
      <ErrorView
        title={error || 'Job Not Found'}
        message='No payment has been submitted here. Check the job details or contact support if the problem continues.'
        onRetry={() => {
          setError(null);
          loadJobDetails();
        }}
        retryLabel='Try Again'
        variant='fullscreen'
      />
    );
  }

  if (!paymentDetails) {
    return (
      <HomeownerPageWrapper>
        <LoadingSpinner size='lg' />
      </HomeownerPageWrapper>
    );
  }

  const { platformFee, stripeFee, totalAmount, contractorPayout } =
    paymentDetails;
  const fmtGBP = (n: number) =>
    `£${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <HomeownerPageWrapper>
      {/* `me-legacy-fit` palette-maps this still-legacy page's Tailwind
          classes onto the Mint Editorial tokens. The shim is self-gating
          — its selectors require a `.me-root` ancestor (only the Mint
          Editorial shell provides one) — so opted-out users are
          unaffected. */}
      <div className='max-w-6xl mx-auto me-legacy-fit'>
        {/* Back button */}
        <button
          onClick={() => router.back()}
          className='inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800 transition-colors mb-6 group'
        >
          <ChevronLeft
            size={16}
            className='group-hover:-translate-x-0.5 transition-transform'
          />
          Back to job
        </button>

        {/* Page header */}
        <div className='mb-8'>
          <div className='flex items-start gap-4'>
            <div className='w-12 h-12 rounded-xl bg-gradient-to-br from-teal-500 to-teal-600 flex items-center justify-center shadow-lg shadow-teal-500/20'>
              <CreditCard size={22} className='text-white' />
            </div>
            <div>
              <h1 className='text-2xl font-bold text-gray-900'>
                Secure Payment
              </h1>
              <p className='text-gray-500 mt-0.5'>
                Review the signed amount before paying for this job
              </p>
            </div>
          </div>
        </div>

        {/* Two-column layout */}
        <div className='grid grid-cols-1 lg:grid-cols-3 gap-8'>
          {/* Left column — Payment form */}
          <div className='lg:col-span-2 space-y-6'>
            {/* Job card */}
            <div className='bg-white rounded-2xl border border-gray-200 overflow-hidden'>
              <div className='bg-gradient-to-r from-gray-50 to-white px-6 py-4 border-b border-gray-100'>
                <div className='flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gray-400'>
                  <Receipt size={13} />
                  Job Details
                </div>
              </div>
              <div className='p-6'>
                <div className='flex justify-between items-start gap-4'>
                  <div className='min-w-0 flex-1'>
                    <h3 className='text-lg font-bold text-gray-900 truncate'>
                      {job.title}
                    </h3>
                    {job.description && (
                      <p className='text-sm text-gray-500 mt-1 line-clamp-2'>
                        {job.description}
                      </p>
                    )}
                    <div className='flex flex-wrap items-center gap-3 mt-3'>
                      {job.category && (
                        <span className='inline-flex items-center gap-1 px-2.5 py-1 bg-teal-50 text-teal-700 text-xs font-medium rounded-full border border-teal-100'>
                          <Building2 size={12} />
                          {job.category}
                        </span>
                      )}
                      {job.location && (
                        <span className='inline-flex items-center gap-1 text-xs text-gray-500'>
                          <MapPin size={12} />
                          {typeof job.location === 'string'
                            ? job.location
                            : 'Not specified'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className='text-right shrink-0'>
                    <div className='text-[11px] uppercase tracking-wider font-medium text-gray-400 mb-1'>
                      Amount
                    </div>
                    <div className='text-2xl font-bold text-teal-600'>
                      {fmtGBP(totalAmount)}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Error banner */}
            {paymentError && (
              <div className='flex items-center gap-3 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700'>
                <AlertTriangle size={16} className='shrink-0' />
                {paymentError}
              </div>
            )}

            {/* Stripe payment form */}
            <div className='bg-white rounded-2xl border border-gray-200 overflow-hidden'>
              <div className='bg-gradient-to-r from-gray-50 to-white px-6 py-4 border-b border-gray-100'>
                <div className='flex items-center justify-between'>
                  <div className='flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gray-400'>
                    <Lock size={13} />
                    Payment Method
                  </div>
                  <div className='flex items-center gap-1.5 text-xs text-green-600 font-medium'>
                    <ShieldCheck size={13} />
                    Stripe checkout
                  </div>
                </div>
              </div>
              <div className='p-6'>
                <PaymentForm
                  jobId={job.id}
                  contractorId={job.contractor_id || ''}
                  jobTitle={job.title}
                  defaultAmount={totalAmount}
                  agreement={paymentDetails.agreement}
                  onSuccess={handlePaymentSuccess}
                  onError={handlePaymentError}
                  onCancel={handleCancel}
                />
              </div>
            </div>
          </div>

          {/* Right column — Summary sidebar */}
          <div className='space-y-6'>
            {/* Payment breakdown */}
            <div className='bg-white rounded-2xl border border-gray-200 overflow-hidden sticky top-6'>
              <div className='bg-gradient-to-r from-teal-600 to-teal-500 px-6 py-5'>
                <div className='flex items-center gap-2 text-teal-100 text-xs font-semibold uppercase tracking-wider mb-2'>
                  <Wallet size={13} />
                  Payment Summary
                </div>
                <div className='text-3xl font-bold text-white'>
                  {fmtGBP(totalAmount)}
                </div>
                <div className='text-teal-100 text-sm mt-0.5'>
                  Agreed total before any account credit
                </div>
              </div>

              <div className='p-6 space-y-4'>
                {/* Fee breakdown */}
                <div className='space-y-3'>
                  <div className='flex justify-between text-sm'>
                    <span className='text-gray-500'>Contractor receives</span>
                    <span className='font-semibold text-gray-900'>
                      {fmtGBP(contractorPayout)}
                    </span>
                  </div>
                  <div className='flex justify-between text-sm'>
                    <span className='text-gray-500'>Platform fee</span>
                    <span className='text-gray-600'>{fmtGBP(platformFee)}</span>
                  </div>
                  <div className='flex justify-between text-sm'>
                    <span className='text-gray-500'>
                      Estimated processing cost (paid by Mintenance)
                    </span>
                    <span className='text-gray-600'>{fmtGBP(stripeFee)}</span>
                  </div>
                  <div className='border-t border-gray-100 pt-3 flex justify-between'>
                    <span className='text-sm font-semibold text-gray-900'>
                      Total
                    </span>
                    <span className='text-lg font-bold text-teal-600'>
                      {fmtGBP(totalAmount)}
                    </span>
                  </div>
                </div>

                {/* Protected Payment steps */}
                <div className='bg-gray-50 rounded-xl p-4 mt-2'>
                  <div className='text-xs font-semibold uppercase tracking-wider text-gray-400 mb-3'>
                    How payment works
                  </div>
                  <div className='space-y-3'>
                    {[
                      {
                        icon: Banknote,
                        label: 'You pay through Stripe',
                        desc: 'The contractor is paid separately',
                      },
                      {
                        icon: Building2,
                        label: 'Contractor completes work',
                        desc: 'Review the completion photos',
                      },
                      {
                        icon: CheckCircle2,
                        label: 'Review the work',
                        desc: 'Approve it or report a problem',
                      },
                      {
                        icon: ArrowRight,
                        label: 'Transfer to the contractor',
                        desc: 'Subject to checks, holds and dispute review',
                      },
                    ].map((step, i) => (
                      <div key={i} className='flex items-start gap-3'>
                        <div className='w-7 h-7 rounded-lg bg-white border border-gray-200 flex items-center justify-center shrink-0 mt-0.5'>
                          <step.icon size={14} className='text-teal-600' />
                        </div>
                        <div>
                          <div className='text-sm font-medium text-gray-800'>
                            {step.label}
                          </div>
                          <div className='text-xs text-gray-400'>
                            {step.desc}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Trust badges */}
                <div className='flex items-center justify-center gap-4 pt-3 border-t border-gray-100'>
                  <div className='flex items-center gap-1 text-[11px] text-gray-400'>
                    <ShieldCheck size={12} className='text-green-500' />
                    Conditional transfer
                  </div>
                  <div className='w-px h-3 bg-gray-200' />
                  <div className='flex items-center gap-1 text-[11px] text-gray-400'>
                    <Lock size={12} className='text-green-500' />
                    Stripe payments
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </HomeownerPageWrapper>
  );
}

export default function JobPaymentPage() {
  const params = useParams();
  return (
    <ErrorBoundary componentName='JobPaymentPage'>
      <JobPaymentPageContent key={String(params?.id)} />
    </ErrorBoundary>
  );
}
