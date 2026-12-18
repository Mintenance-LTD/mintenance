'use client';

import { SessionRetry } from '@/components/auth/SessionRetry';
import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { readPendingRefund, submitRefund } from '@/lib/payments/refund-request';
import { useParams, useRouter } from 'next/navigation';
import { disputeHref } from '@/lib/disputes/presentation';
import {
  ArrowLeft,
  Download,
  CheckCircle,
  XCircle,
  Clock,
  CreditCard,
  Building2,
  Calendar,
  FileText,
  RefreshCw,
  Mail,
  Phone,
  Printer,
  AlertCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { MotionDiv } from '@/components/ui/MotionDiv';
import { downloadPaymentRecord } from '@/lib/payments/payment-record';
import { paymentAmounts } from '@/lib/payments/payment-amounts';
import { useCurrentUser } from '@/hooks/useCurrentUser';

// Animation variants
const fadeIn = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

interface Transaction {
  id: string;
  type: 'payment' | 'refund' | 'payout' | 'fee';
  status:
    | 'completed'
    | 'pending'
    | 'failed'
    | 'refunded'
    | 'disputed'
    | 'held'
    | 'released'
    | 'release_pending';
  amount: number;
  remainingAmount: number;
  currency: string;
  date: string;
  description: string;
  jobId?: string;
  jobTitle?: string;
  contractor: {
    id: string;
    name: string;
    email: string;
    phone: string;
    company?: string;
  };
  paymentMethod: {
    type: 'card' | 'bank_account';
    last4: string;
    brand?: string;
  };
  invoice?: {
    id: string;
    number: string;
    url: string;
  };
  receipt?: {
    url: string;
  };
  refundable: boolean;
  timeline: {
    status: string;
    date: string;
    description: string;
  }[];
}

export default function TransactionDetailPage2025() {
  const params = useParams();
  const transactionId = params.transactionId as string;
  return (
    <TransactionReceipt key={transactionId} transactionId={transactionId} />
  );
}

function TransactionReceipt({ transactionId }: { transactionId: string }) {
  const router = useRouter();
  const {
    user,
    loading: loadingUser,
    error: sessionError,
    refresh: retrySession,
  } = useCurrentUser();

  const [transaction, setTransaction] = useState<Transaction | null>(null);
  const [loading, setLoading] = useState(true);
  const [receiptError, setReceiptError] = useState('');
  const [attempt, setAttempt] = useState(0);

  // Fetch transaction data
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    setLoading(true);
    setReceiptError('');
    const fetchTransaction = async () => {
      try {
        const response = await fetch(
          `/api/payments/history?transactionId=${encodeURIComponent(transactionId)}`,
          { signal: controller.signal, cache: 'no-store' }
        );
        if ([400, 403, 404].includes(response.status)) {
          throw new Error(
            'This receipt is unavailable or you no longer have access.'
          );
        }
        if (!response.ok)
          throw new Error('The receipt could not be loaded. Please retry.');

        const data = await response.json().catch(() => null);
        if (!Array.isArray(data?.payments)) {
          throw new Error('The receipt could not be loaded. Please retry.');
        }
        const found = data.payments.find(
          (p: { id: string }) => p.id === transactionId
        );

        if (!found) {
          throw new Error(
            'This receipt is unavailable or you no longer have access.'
          );
        }

        if (controller.signal.aborted) return;
        // Mock some additional data that would normally come from the API
        setTransaction({
          id: found.id,
          type: 'payment',
          status: found.status as Transaction['status'],
          amount: found.amount,
          remainingAmount: found.remainingAmount,
          currency: 'GBP',
          date: found.createdAt,
          description: `Payment for ${found.job?.title || 'Service'}`,
          jobId: found.jobId,
          jobTitle: found.job?.title || 'Service',
          contractor: {
            id: found.payeeId || 'unknown',
            name:
              `${found.payee?.first_name || ''} ${found.payee?.last_name || ''}`.trim() ||
              'Contractor',
            email: found.payee?.email || 'Not available',
            phone: found.payee?.phone || '',
            company: found.payee?.company_name || '',
          },
          paymentMethod: {
            type: 'card',
            last4: found.payment_method_last4 || '••••',
            brand: found.payment_method_brand || 'Card',
          },
          refundable:
            found.payerId === user.id &&
            !found.refundNeedsReview &&
            ((found.status === 'held' && found.remainingAmount > 0) ||
              !!readPendingRefund(user.id, found.id)),
          timeline: [
            {
              status: 'Payment initiated',
              date: found.createdAt,
              description: 'Payment request created',
            },
            {
              status:
                found.status === 'completed'
                  ? 'Payment completed'
                  : 'Payment in progress',
              date: found.updatedAt || found.createdAt,
              description: `Transaction ${found.status}`,
            },
          ],
        });
      } catch (error) {
        if (!controller.signal.aborted) {
          setReceiptError(
            error instanceof Error
              ? error.message
              : 'The receipt could not be loaded.'
          );
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    void fetchTransaction();
    return () => controller.abort();
  }, [user, transactionId, attempt]);

  const [showRefundModal, setShowRefundModal] = useState(false);
  const [refundLimit, setRefundLimit] = useState(0);
  const [refundAmount, setRefundAmount] = useState(
    transaction?.amount?.toString() || '0'
  );
  const [refundReason, setRefundReason] = useState('');

  const getStatusIcon = (status: Transaction['status']) => {
    switch (status) {
      case 'released':
      case 'completed':
        return <CheckCircle className='w-6 h-6 text-green-500' />;
      case 'held':
      case 'release_pending':
      case 'pending':
        return <Clock className='w-6 h-6 text-yellow-500' />;
      case 'failed':
      case 'disputed':
        return <XCircle className='w-6 h-6 text-red-500' />;
      case 'refunded':
        return <RefreshCw className='w-6 h-6 text-blue-500' />;
    }
  };

  const getStatusColor = (status: Transaction['status']) => {
    switch (status) {
      case 'released':
      case 'completed':
        return 'bg-green-100 text-green-800 border-green-200';
      case 'held':
      case 'release_pending':
      case 'pending':
        return 'bg-yellow-100 text-yellow-800 border-yellow-200';
      case 'failed':
      case 'disputed':
        return 'bg-red-100 text-red-800 border-red-200';
      case 'refunded':
        return 'bg-blue-100 text-blue-800 border-blue-200';
    }
  };

  const handleDownloadReceipt = () => {
    if (!transaction) return;
    downloadPaymentRecord({
      id: transaction.id,
      amount: transaction.amount,
      remainingAmount: transaction.remainingAmount,
      status: transaction.status,
      created_at: transaction.date,
      job_title: transaction.jobTitle,
      contractor_name: transaction.contractor.name,
    });
  };

  const handlePrint = () => {
    window.print();
  };

  const refundInFlight = useRef(false);
  const [submittingRefund, setSubmittingRefund] = useState(false);
  const handleRefund = async () => {
    if (!transaction || !user || refundInFlight.current) return;

    if (!refundReason.trim()) {
      toast.error('Please provide a reason for the refund');
      return;
    }

    const parsedRefundAmount = parseFloat(refundAmount);
    if (
      isNaN(parsedRefundAmount) ||
      parsedRefundAmount <= 0 ||
      parsedRefundAmount > refundLimit
    ) {
      toast.error('Invalid refund amount');
      return;
    }

    refundInFlight.current = true;
    setSubmittingRefund(true);
    try {
      // Fetch CSRF token
      const csrfRes = await fetch('/api/csrf', {
        method: 'GET',
        credentials: 'include',
      });
      const { token: csrfToken } = csrfRes.ok
        ? await csrfRes.json()
        : { token: '' };
      if (csrfToken) await new Promise((r) => setTimeout(r, 50));

      if (!csrfToken)
        throw new Error('Could not validate your session. Please retry.');
      const pending = readPendingRefund(user.id, transaction.id);
      const result = await submitRefund(
        user.id,
        {
          jobId: transaction.jobId ?? '',
          escrowTransactionId: transaction.id,
          amount:
            pending && pending.body.amount === undefined
              ? undefined
              : parsedRefundAmount,
          reason: refundReason,
        },
        csrfToken
      );
      setTransaction({
        ...transaction,
        remainingAmount: result.remainingAmount,
        status: result.remainingAmount === 0 ? 'refunded' : 'held',
        refundable: result.remainingAmount > 0,
      });
      toast.success('Refund confirmed');
      setShowRefundModal(false);
      setRefundAmount(result.remainingAmount.toString());
      setRefundReason('');
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Failed to process refund'
      );
    } finally {
      refundInFlight.current = false;
      setSubmittingRefund(false);
    }
  };

  if (!loadingUser && !user && sessionError)
    return <SessionRetry retry={retrySession} />;
  if (loadingUser || (user && loading)) {
    return (
      <div className='min-h-screen flex items-center justify-center'>
        <div className='text-center'>
          <div className='animate-spin w-12 h-12 border-4 border-teal-600 border-t-transparent rounded-full mx-auto mb-4' />
          <p className='text-gray-600'>Loading transaction details...</p>
        </div>
      </div>
    );
  }

  if (!user || !transaction || receiptError) {
    return (
      <div className='mx-auto max-w-3xl p-6'>
        <section className='card card-pad' role='alert'>
          <h1 className='t-h2'>Unable to open receipt</h1>
          <p className='mt-2'>
            {!user
              ? 'Sign in to view this receipt.'
              : receiptError || 'This receipt is unavailable.'}
          </p>
          <div className='mt-4 flex items-center gap-3'>
            {user ? (
              <button
                type='button'
                className='btn btn-secondary'
                onClick={() => setAttempt((value) => value + 1)}
              >
                Retry
              </button>
            ) : (
              <Link
                className='btn btn-primary'
                href={
                  '/login?redirect=' +
                  encodeURIComponent(`/payments/${transactionId}`)
                }
              >
                Sign in
              </Link>
            )}
            <Link href='/payments' className='btn btn-ghost'>
              Back to Payments
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <>
      <div className='min-h-screen bg-gray-50'>
        <div className='max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8'>
          {/* Header */}
          <MotionDiv
            initial='hidden'
            animate='visible'
            variants={fadeIn}
            className='mb-6'
          >
            <Link
              href='/payments'
              className='flex items-center gap-2 text-gray-600 hover:text-gray-900 mb-4 transition-colors'
            >
              <ArrowLeft className='w-5 h-5' />
              Back to Payments
            </Link>

            <div className='flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4'>
              <div>
                <h1 className='text-3xl font-bold text-gray-900 mb-2'>
                  Receipt
                </h1>
                <p className='text-gray-600'>
                  Transaction ID: {transaction.id.substring(0, 8)}
                </p>
              </div>

              <div className='flex flex-wrap gap-3'>
                {transaction.status === 'disputed' && (
                  <button
                    onClick={() => router.push(disputeHref(transaction.id))}
                    className='px-4 py-2 border rounded-lg'
                  >
                    View dispute
                  </button>
                )}
                <button
                  onClick={handleDownloadReceipt}
                  className='flex items-center gap-2 px-4 py-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors'
                >
                  <Download className='w-4 h-4' />
                  Download
                </button>
                <button
                  onClick={handlePrint}
                  className='flex items-center gap-2 px-4 py-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors'
                >
                  <Printer className='w-4 h-4' />
                  Print
                </button>
              </div>
            </div>
          </MotionDiv>

          {/* Content */}
          <div className='grid grid-cols-1 lg:grid-cols-3 gap-6'>
            {/* Main Content */}
            <div className='lg:col-span-2 space-y-6'>
              {/* Receipt Card */}
              <MotionDiv
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
                className='bg-white rounded-xl shadow-sm border border-gray-200 p-8'
              >
                <div className='flex items-start justify-between mb-6 pb-6 border-b border-gray-200'>
                  <div>
                    <h2 className='text-2xl font-bold text-gray-900 mb-1'>
                      £
                      {transaction.amount.toLocaleString('en-GB', {
                        minimumFractionDigits: 2,
                      })}
                    </h2>
                    <p className='text-gray-600'>{transaction.description}</p>
                  </div>
                  <div className='flex items-center gap-2'>
                    {getStatusIcon(transaction.status)}
                    <span
                      className={`px-3 py-1 rounded-full text-sm font-medium border ${getStatusColor(
                        transaction.status
                      )}`}
                    >
                      {transaction.status.charAt(0).toUpperCase() +
                        transaction.status.slice(1)}
                    </span>
                  </div>
                </div>

                {/* Job Details */}
                <div className='mb-6'>
                  <h3 className='text-lg font-semibold text-gray-900 mb-4'>
                    Job Details
                  </h3>
                  <div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
                    <div className='flex items-start gap-3'>
                      <FileText className='w-5 h-5 text-gray-400 mt-1' />
                      <div>
                        <p className='text-sm text-gray-600'>Job</p>
                        {transaction.jobId ? (
                          <button
                            onClick={() =>
                              router.push(`/jobs/${transaction.jobId}`)
                            }
                            className='font-medium text-teal-600 hover:text-teal-700'
                          >
                            {transaction.jobTitle}
                          </button>
                        ) : (
                          <p className='font-medium text-gray-900'>
                            {transaction.jobTitle}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className='flex items-start gap-3'>
                      <Calendar className='w-5 h-5 text-gray-400 mt-1' />
                      <div>
                        <p className='text-sm text-gray-600'>Date</p>
                        <p className='font-medium text-gray-900'>
                          {new Date(transaction.date).toLocaleDateString(
                            'en-GB',
                            {
                              day: 'numeric',
                              month: 'long',
                              year: 'numeric',
                            }
                          )}
                        </p>
                      </div>
                    </div>

                    <div className='flex items-start gap-3'>
                      <CreditCard className='w-5 h-5 text-gray-400 mt-1' />
                      <div>
                        <p className='text-sm text-gray-600'>Payment Method</p>
                        <p className='font-medium text-gray-900'>
                          {transaction.paymentMethod.brand} ••••{' '}
                          {transaction.paymentMethod.last4}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Pricing Breakdown */}
                <div className='mt-6'>
                  <p>Recorded amount: £{transaction.amount.toFixed(2)}</p>
                  <p>
                    Refunded: £{paymentAmounts(transaction).refunded.toFixed(2)}
                  </p>
                  <p>
                    Amount after refunds: £
                    {paymentAmounts(transaction).remaining.toFixed(2)}
                  </p>
                  <p className='text-sm text-gray-600 mt-2'>
                    This is a payment record, not a VAT invoice. Request any tax
                    invoice from the contractor.
                  </p>
                </div>
              </MotionDiv>
            </div>

            {/* Sidebar */}
            <div className='space-y-6'>
              {/* Contractor Info */}
              <MotionDiv
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className='bg-white rounded-xl shadow-sm border border-gray-200 p-6'
              >
                <h3 className='text-lg font-semibold text-gray-900 mb-4'>
                  Contractor Info
                </h3>

                <div className='space-y-4'>
                  <div>
                    <p className='text-sm text-gray-600 mb-1'>Name</p>
                    <p className='font-medium text-gray-900'>
                      {transaction.contractor.name || 'Not available'}
                    </p>
                  </div>

                  {transaction.contractor.company && (
                    <div>
                      <p className='text-sm text-gray-600 mb-1'>Company</p>
                      <p className='font-medium text-gray-900 flex items-center gap-2'>
                        <Building2 className='w-4 h-4 text-gray-400' />
                        {transaction.contractor.company}
                      </p>
                    </div>
                  )}

                  <div>
                    <p className='text-sm text-gray-600 mb-1'>Email</p>
                    {transaction.contractor.email?.includes('@') ? (
                      <a
                        href={`mailto:${transaction.contractor.email}`}
                        className='font-medium text-teal-600 hover:text-teal-700 flex items-center gap-2 break-all'
                      >
                        <Mail className='w-4 h-4 flex-shrink-0' />
                        {transaction.contractor.email}
                      </a>
                    ) : (
                      <p className='text-sm text-gray-600'>
                        Email not provided
                      </p>
                    )}
                  </div>

                  {transaction.contractor.phone && (
                    <div>
                      <p className='text-sm text-gray-600 mb-1'>Phone</p>
                      <a
                        href={`tel:${transaction.contractor.phone}`}
                        className='font-medium text-teal-600 hover:text-teal-700 flex items-center gap-2'
                      >
                        <Phone className='w-4 h-4' />
                        {transaction.contractor.phone}
                      </a>
                    </div>
                  )}

                  {transaction.contractor.id !== 'unknown' && (
                    <button
                      onClick={() =>
                        router.push(`/contractors/${transaction.contractor.id}`)
                      }
                      className='w-full mt-4 px-4 py-2 bg-teal-600 text-white rounded-lg hover:bg-teal-700 transition-colors'
                    >
                      View Profile
                    </button>
                  )}
                </div>
              </MotionDiv>

              {/* Actions */}
              <MotionDiv
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 }}
                className='bg-white rounded-xl shadow-sm border border-gray-200 p-6'
              >
                <h3 className='text-lg font-semibold text-gray-900 mb-4'>
                  Actions
                </h3>

                <div className='space-y-3'>
                  <button
                    onClick={handleDownloadReceipt}
                    className='w-full px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors flex items-center justify-center gap-2'
                  >
                    <Download className='w-4 h-4' />
                    Download payment record
                  </button>

                  {transaction.refundable && (
                    <button
                      onClick={() => {
                        try {
                          const pending = readPendingRefund(
                            user!.id,
                            transaction.id
                          );
                          setRefundReason(pending?.body.reason ?? '');
                          const available = pending
                            ? (pending.body.amount ?? transaction.amount)
                            : transaction.remainingAmount;
                          setRefundLimit(available);
                          setRefundAmount(String(available));
                          setShowRefundModal(true);
                        } catch (error) {
                          toast.error(
                            error instanceof Error
                              ? error.message
                              : 'Could not recover refund request'
                          );
                        }
                      }}
                      className='w-full px-4 py-2 bg-red-50 text-red-700 border border-red-200 rounded-lg hover:bg-red-100 transition-colors flex items-center justify-center gap-2'
                    >
                      <RefreshCw className='w-4 h-4' />
                      Request Refund
                    </button>
                  )}
                </div>
              </MotionDiv>
            </div>
          </div>
        </div>
      </div>

      {/* Refund Modal */}
      {showRefundModal && (
        <div className='fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50'>
          <MotionDiv
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className='bg-white rounded-xl shadow-2xl max-w-md w-full p-6'
          >
            <h3 className='text-xl font-bold text-gray-900 mb-4'>
              Request Refund
            </h3>

            <div className='space-y-4 mb-6'>
              <div>
                <label className='block text-sm font-medium text-gray-700 mb-2'>
                  Refund Amount
                </label>
                <div className='relative'>
                  <span className='absolute left-3 top-1/2 -translate-y-1/2 text-gray-500'>
                    £
                  </span>
                  <input
                    type='number'
                    value={refundAmount}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setRefundAmount(e.target.value)
                    }
                    max={refundLimit}
                    step='0.01'
                    className='w-full pl-8 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-transparent'
                  />
                </div>
                <p className='text-xs text-gray-500 mt-1'>
                  Maximum: £{refundLimit.toFixed(2)}
                </p>
              </div>

              <div>
                <label className='block text-sm font-medium text-gray-700 mb-2'>
                  Reason for Refund
                </label>
                <textarea
                  value={refundReason}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    setRefundReason(e.target.value)
                  }
                  rows={4}
                  className='w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-transparent resize-none'
                  placeholder='Please provide a reason for the refund request...'
                />
              </div>

              <div className='bg-yellow-50 border border-yellow-200 rounded-lg p-4'>
                <div className='flex gap-2'>
                  <AlertCircle className='w-5 h-5 text-yellow-600 flex-shrink-0' />
                  <p className='text-sm text-yellow-800'>
                    Refunds typically take 5-10 business days to process and
                    appear on your statement.
                  </p>
                </div>
              </div>
            </div>

            <div className='flex gap-3'>
              <button
                disabled={submittingRefund}
                onClick={() => setShowRefundModal(false)}
                className='flex-1 px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition-colors'
              >
                Cancel
              </button>
              <button
                onClick={handleRefund}
                disabled={submittingRefund}
                className='flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors'
              >
                {submittingRefund ? 'Checking refund…' : 'Submit Refund'}
              </button>
            </div>
          </MotionDiv>
        </div>
      )}
    </>
  );
}
