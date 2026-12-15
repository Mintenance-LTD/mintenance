'use client';

import React, { FormEvent, useMemo, useState, useEffect } from 'react';
import styles from './quote-form.module.css';
import { getCsrfHeaders } from '@/lib/csrf-client';
import { useRouter, useSearchParams } from 'next/navigation';
import { theme } from '@/lib/theme';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { Button } from '@/components/ui/Button';
import { PageLayout, PageHeader } from '@/components/ui/PageLayout';
import { Card } from '@/components/ui/Card.unified';
import { NotificationBanner } from '@/components/ui/NotificationBanner';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { Badge } from '@/components/ui/Badge.unified';
import { Plus, Trash2 } from 'lucide-react';
import {
  computeVat,
  vatRatePercent,
  defaultVatCodeForContractor,
  VAT_RATE_CODES,
  UK_VAT_RATES,
  type VatRateCode,
} from '@mintenance/shared';

const StatusChip = Badge;

interface LineItem {
  description: string;
  quantity: number;
  unit_price: number;
}

type Feedback = { tone: 'success' | 'error'; message: string } | null;

const REQUIRED_STEPS = [
  { id: 'project', label: 'Project details' },
  { id: 'client', label: 'Client information' },
  { id: 'lineItems', label: 'Line items' },
  { id: 'review', label: 'Review draft' },
] as const;

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(
    value || 0
  );

function quoteValidityDate(days: number) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function CreateQuoteClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [projectTitle, setProjectTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [lineItems, setLineItems] = useState<LineItem[]>([
    { description: '', quantity: 1, unit_price: 0 },
  ]);
  const [notes, setNotes] = useState('');
  const [validDays, setValidDays] = useState(30);
  // VAT is defaulted from the contractor's registration status, NOT to ON.
  // A non-registered contractor cannot charge VAT at all (locked to exempt).
  const [vatRegistered, setVatRegistered] = useState<boolean | null>(null);
  const [vatCode, setVatCode] = useState<VatRateCode>('exempt');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  // Pre-fill form from URL params (when coming from Messages)
  useEffect(() => {
    const jobId = searchParams.get('jobId');
    const jobTitle = searchParams.get('jobTitle');
    const clientNameParam = searchParams.get('clientName');
    const clientEmailParam = searchParams.get('clientEmail');

    if (jobTitle) {
      setProjectTitle(jobTitle);
    }
    if (clientNameParam) {
      setClientName(clientNameParam);
    }
    if (clientEmailParam) {
      setClientEmail(clientEmailParam);
    }
    if (jobId && jobTitle) {
      // Optionally add a reference to the job in notes
      setNotes(`Quote for Job #${jobId}`);
    }
  }, [searchParams]);

  // Load the contractor's VAT-registration status and default the VAT rate
  // from it. Until known, assume not-registered (no VAT) — the safe default.
  useEffect(() => {
    let active = true;
    fetch('/api/contractor/tax-info?optional=1', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (!active) return;
        const registered = Boolean(body?.data?.vatRegistered);
        setVatRegistered(registered);
        setVatCode(defaultVatCodeForContractor(registered));
      })
      .catch(() => {
        if (!active) return;
        setVatRegistered(false);
        setVatCode('exempt');
      });
    return () => {
      active = false;
    };
  }, []);

  const subtotal = lineItems.reduce(
    (sum, item) => sum + item.quantity * item.unit_price,
    0
  );
  const tax = computeVat(subtotal, vatCode);
  const total = subtotal + tax;

  const basicDetailsComplete = Boolean(projectTitle.trim());
  const clientDetailsComplete = Boolean(
    clientName.trim() && clientEmail.trim()
  );
  const lineItemsComplete =
    lineItems.length > 0 &&
    lineItems.every(
      (item) =>
        item.description.trim() && item.quantity > 0 && item.unit_price >= 0
    ) &&
    total > 0;
  const reviewComplete =
    basicDetailsComplete && clientDetailsComplete && lineItemsComplete;

  const completedSteps = [
    basicDetailsComplete,
    clientDetailsComplete,
    lineItemsComplete,
    reviewComplete,
  ].filter(Boolean).length;
  const progressValue = Math.round(
    (completedSteps / REQUIRED_STEPS.length) * 100
  );

  const handleAddLineItem = () => {
    setLineItems([
      ...lineItems,
      { description: '', quantity: 1, unit_price: 0 },
    ]);
  };

  const handleRemoveLineItem = (index: number) => {
    setLineItems(lineItems.filter((_, i) => i !== index));
  };

  const handleUpdateLineItem = (
    index: number,
    field: keyof LineItem,
    value: string | number
  ) => {
    const updated = [...lineItems];
    updated[index] = { ...updated[index], [field]: value };
    setLineItems(updated);
  };

  const resetStateAfterSubmit = () => {
    setProjectTitle('');
    setClientName('');
    setClientEmail('');
    setClientPhone('');
    setLineItems([{ description: '', quantity: 1, unit_price: 0 }]);
    setNotes('');
    setValidDays(30);
  };

  const feedbackRef = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (feedback) feedbackRef.current?.focus();
  }, [feedback]);

  const performSubmit = async (status: 'draft' | 'review') => {
    if (isSubmitting) return;
    if (!reviewComplete) {
      setFeedback({
        tone: 'error',
        message:
          'Add project and client details and a positive quote total before saving.',
      });
      return;
    }
    setIsSubmitting(true);
    setFeedback(null);

    try {
      const response = await fetch('/api/contractor/quotes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(await getCsrfHeaders()),
        },
        credentials: 'include',
        body: JSON.stringify({
          title: projectTitle.trim(),
          clientName,
          clientEmail,
          clientPhone,
          lineItems: lineItems.map(({ description, quantity, unit_price }) => ({
            description: description.trim(),
            quantity,
            unitPrice: unit_price,
            total: quantity * unit_price,
          })),
          notes,
          validUntil: quoteValidityDate(validDays),
          // Persist the VAT rate USED (percent) + amount on the quote row so
          // historic quotes are never recomputed from today's rate.
          subtotal,
          taxRate: vatRatePercent(vatCode),
          taxAmount: tax,
          totalAmount: total,
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(
          error.message ||
            (typeof error.error === 'string'
              ? error.error
              : error.error?.message) ||
            'Failed to save quote'
        );
      }

      const data = await response.json();
      if (status === 'review') {
        router.push(`/contractor/quotes/${data.quote.id}`);
        router.refresh();
        return;
      }
      resetStateAfterSubmit();
      router.refresh();
      setFeedback({
        tone: 'success',
        message:
          'Quote saved as draft. Open it from Quotes to review and send.',
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'Something went wrong while saving your quote.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const clientEmailInput = React.useRef<HTMLInputElement>(null);
  const handleSaveDraft = async () => {
    const emailField = clientEmailInput.current;
    if (emailField?.validity.typeMismatch) {
      emailField.focus();
      emailField.reportValidity();
      return;
    }
    if (validDays < 1 || validDays > 365 || !Number.isInteger(validDays)) {
      setFeedback({
        tone: 'error',
        message: 'Choose a validity period of 1 to 365 whole days.',
      });
      return;
    }
    await performSubmit('draft');
  };

  const handleSendQuote = async (event: FormEvent) => {
    event.preventDefault();

    if (!reviewComplete) {
      setFeedback({
        tone: 'error',
        message:
          'Add project and client details and a positive quote total before saving.',
      });
      return;
    }

    await performSubmit('review');
  };

  const stepCompletionMap = useMemo(
    () => ({
      project: basicDetailsComplete,
      client: clientDetailsComplete,
      lineItems: lineItemsComplete,
      review: reviewComplete,
    }),
    [
      basicDetailsComplete,
      clientDetailsComplete,
      lineItemsComplete,
      reviewComplete,
    ]
  );

  return (
    <PageLayout
      sidebar={
        <>
          <Card.Dashboard
            title='Quote progress'
            subtitle='Complete the details, then save your draft for review.'
          >
            <ProgressBar
              ariaLabel='Quote progress'
              value={progressValue}
              tone={progressValue === 100 ? 'success' : 'primary'}
            />
            <div
              style={{
                marginTop: theme.spacing[4],
                display: 'flex',
                flexDirection: 'column',
                gap: theme.spacing[2],
              }}
            >
              {REQUIRED_STEPS.map((step) => (
                <div
                  key={step.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: `${theme.spacing[2]} ${theme.spacing[3]}`,
                    borderRadius: theme.borderRadius.md,
                    backgroundColor: theme.colors.backgroundSecondary,
                  }}
                >
                  <StatusChip
                    variant={stepCompletionMap[step.id] ? 'success' : 'neutral'}
                    withDot
                    size='sm'
                  >
                    {step.label}
                  </StatusChip>
                  <span
                    style={{
                      fontSize: theme.typography.fontSize.xs,
                      color: theme.colors.textSecondary,
                    }}
                  >
                    {stepCompletionMap[step.id] ? 'Done' : 'Pending'}
                  </span>
                </div>
              ))}
            </div>
          </Card.Dashboard>

          <Card.Dashboard
            title='Need help?'
            subtitle='Jump back to your pipeline to review existing quotes.'
          >
            <Button
              variant='outline'
              fullWidth
              onClick={() => router.push('/contractor/quotes')}
            >
              View all quotes
            </Button>
          </Card.Dashboard>
        </>
      }
    >
      <PageHeader
        title='Create quote'
        description='Build a detailed proposal with itemised pricing and clear terms.'
      />

      {feedback && (
        <div ref={feedbackRef} tabIndex={-1} style={{ scrollMarginTop: 96 }}>
          <NotificationBanner
            tone={feedback.tone}
            message={feedback.message}
            onDismiss={() => setFeedback(null)}
            action={
              feedback.tone === 'success' ? (
                <Button
                  variant='ghost'
                  size='sm'
                  onClick={() => router.push('/contractor/quotes')}
                >
                  Go to quotes
                </Button>
              ) : undefined
            }
          />
        </div>
      )}

      <form
        className={styles.form}
        onSubmit={handleSendQuote}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: theme.spacing[6],
        }}
      >
        <Card.Dashboard
          title='Project overview'
          subtitle='Introduce what this quote covers.'
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: theme.spacing[4],
            }}
          >
            <Input
              label='Project title'
              value={projectTitle}
              onChange={(e) => setProjectTitle(e.target.value)}
              placeholder='Kitchen renovation for the Smith family'
              required
            />
            <Textarea
              label='Notes & scope'
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder='Outline the scope of work, timelines, and any assumptions.'
              rows={4}
            />
          </div>
        </Card.Dashboard>

        <Card.Dashboard
          title='Client details'
          subtitle='Let us know who this quote is for.'
        >
          <div style={{ display: 'grid', gap: theme.spacing[4] }}>
            <Input
              label='Client name'
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder='Alex Smith'
              required
            />
            <Input
              ref={clientEmailInput}
              label='Client email'
              type='email'
              value={clientEmail}
              onChange={(e) => setClientEmail(e.target.value)}
              placeholder='alex@example.com'
              required
            />
            <Input
              label='Client phone'
              value={clientPhone}
              onChange={(e) => setClientPhone(e.target.value)}
              placeholder='+44 7700 900000'
            />
          </div>
        </Card.Dashboard>

        <Card.Dashboard
          title='Line items'
          subtitle='Break down labour, materials, or services to show how you reached the total.'
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: theme.spacing[4],
            }}
          >
            {/* Table Header */}
            <div
              className={styles.head}
              aria-hidden='true'
              style={{
                gap: theme.spacing[3],
                padding: `${theme.spacing[2]} ${theme.spacing[3]}`,
                backgroundColor: theme.colors.backgroundSecondary,
                borderRadius: theme.borderRadius.md,
                fontSize: theme.typography.fontSize.sm,
                fontWeight: theme.typography.fontWeight.semibold,
                color: theme.colors.textSecondary,
              }}
            >
              <span>Description</span>
              <span>Quantity</span>
              <span>Rate (£)</span>
              <span>Amount</span>
              <span></span>
            </div>

            {/* Line Items */}
            {lineItems.map((item, index) => (
              <div
                key={`line-item-${index}`}
                className={styles.row}
                style={{
                  gap: theme.spacing[3],
                  alignItems: 'center',
                  padding: theme.spacing[3],
                  backgroundColor: theme.colors.backgroundSecondary,
                  borderRadius: theme.borderRadius.lg,
                  border: `1px solid ${theme.colors.border}`,
                }}
              >
                <div>
                  <span aria-hidden='true' className={styles.fieldName}>
                    Description
                  </span>
                  <Input
                    aria-label={`Line ${index + 1} description`}
                    value={item.description}
                    onChange={(e) =>
                      handleUpdateLineItem(index, 'description', e.target.value)
                    }
                    placeholder='e.g., Fitted cabinets and installation'
                    required
                  />
                </div>
                <div>
                  <span aria-hidden='true' className={styles.fieldName}>
                    Quantity
                  </span>
                  <Input
                    type='number'
                    aria-label={`Line ${index + 1} quantity`}
                    value={item.quantity.toString()}
                    onChange={(e) =>
                      handleUpdateLineItem(
                        index,
                        'quantity',
                        Number(e.target.value) || 0
                      )
                    }
                    min='0'
                    step='any'
                    required
                  />
                </div>
                <div>
                  <span aria-hidden='true' className={styles.fieldName}>
                    Rate (£)
                  </span>
                  <Input
                    type='number'
                    aria-label={`Line ${index + 1} unit price`}
                    value={item.unit_price.toString()}
                    onChange={(e) =>
                      handleUpdateLineItem(
                        index,
                        'unit_price',
                        Number(e.target.value) || 0
                      )
                    }
                    min='0'
                    step='0.01'
                    required
                  />
                </div>
                <div
                  style={{
                    fontSize: theme.typography.fontSize.base,
                    fontWeight: theme.typography.fontWeight.semibold,
                    color: theme.colors.textPrimary,
                  }}
                >
                  <span className={styles.fieldName}>Amount</span>
                  {formatCurrency(item.quantity * item.unit_price)}
                </div>
                {lineItems.length > 1 && (
                  <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    onClick={() => handleRemoveLineItem(index)}
                    aria-label={`Remove line ${index + 1}`}
                    style={{ padding: theme.spacing[1], minWidth: 'auto' }}
                    leftIcon={<Trash2 className='h-4 w-4 text-red-600' />}
                  >
                    <span className='sr-only'>Remove item</span>
                  </Button>
                )}
              </div>
            ))}

            {/* Add Item Button */}
            <Button
              variant='outline'
              type='button'
              onClick={handleAddLineItem}
              leftIcon={<Plus className='h-4 w-4' />}
              style={{ alignSelf: 'flex-start' }}
            >
              <span style={{ marginLeft: theme.spacing[2] }}>
                Add line item
              </span>
            </Button>
          </div>
        </Card.Dashboard>

        <Card.Dashboard title='Pricing summary'>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: theme.spacing[4],
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                color: theme.colors.textSecondary,
              }}
            >
              <span>Subtotal</span>
              <span>{formatCurrency(subtotal)}</span>
            </div>

            {/* VAT — defaulted from registration status. A non-registered
                contractor cannot charge VAT and sees no selector. */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: theme.spacing[2],
              }}
            >
              {vatRegistered ? (
                <>
                  <label
                    htmlFor='vat-rate'
                    style={{ color: theme.colors.textPrimary }}
                  >
                    VAT
                  </label>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: theme.spacing[2],
                    }}
                  >
                    <select
                      id='vat-rate'
                      value={vatCode}
                      onChange={(e) =>
                        setVatCode(e.target.value as VatRateCode)
                      }
                      style={{
                        padding: theme.spacing[1],
                        cursor: 'pointer',
                        color: theme.colors.textPrimary,
                      }}
                    >
                      {VAT_RATE_CODES.map((code) => (
                        <option key={code} value={code}>
                          {UK_VAT_RATES[code].label}
                        </option>
                      ))}
                    </select>
                    <span style={{ color: theme.colors.textSecondary }}>
                      {formatCurrency(tax)}
                    </span>
                  </div>
                </>
              ) : (
                <span style={{ color: theme.colors.textSecondary }}>
                  VAT not applied — you are not VAT-registered. Add a VAT number
                  in your tax information to charge VAT.
                </span>
              )}
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                paddingTop: theme.spacing[3],
                borderTop: `2px solid ${theme.colors.border}`,
                fontSize: theme.typography.fontSize.lg,
              }}
            >
              <strong>Total</strong>
              <strong style={{ color: theme.colors.primary }}>
                {formatCurrency(total)}
              </strong>
            </div>

            <div
              style={{
                padding: theme.spacing[3],
                backgroundColor: theme.colors.backgroundSecondary,
                borderRadius: theme.borderRadius.md,
              }}
            >
              <Input
                label='Quote valid for (days)'
                type='number'
                value={validDays.toString()}
                onChange={(e) =>
                  setValidDays(Math.max(1, Number(e.target.value) || 30))
                }
                min='1'
                max='365'
              />
            </div>
          </div>
        </Card.Dashboard>

        <div
          style={{
            display: 'flex',
            gap: theme.spacing[3],
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
          }}
        >
          <Button
            type='button'
            variant='outline'
            onClick={() => router.push('/contractor/quotes')}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type='button'
            variant='outline'
            onClick={handleSaveDraft}
            disabled={isSubmitting}
          >
            {isSubmitting ? 'Saving...' : 'Save draft'}
          </Button>
          <Button type='submit' variant='primary' disabled={isSubmitting}>
            {isSubmitting ? 'Saving...' : 'Save and review draft'}
          </Button>
        </div>
      </form>
    </PageLayout>
  );
}
