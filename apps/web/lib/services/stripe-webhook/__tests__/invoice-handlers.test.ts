// globals: true in vitest.config — do not import from 'vitest' directly (breaks in v4)
import type Stripe from 'stripe';

const {
  retrieve,
  syncHomeowner,
  syncContractor,
  mockFrom,
  mockLoggerInfo,
  mockLoggerWarn,
  mockLoggerError,
} = vi.hoisted(() => ({
  retrieve: vi.fn(),
  syncHomeowner: vi.fn(),
  syncContractor: vi.fn(),
  mockFrom: vi.fn(),
  mockLoggerInfo: vi.fn(),
  mockLoggerWarn: vi.fn(),
  mockLoggerError: vi.fn(),
}));

vi.mock('@/lib/stripe', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/stripe')>()),
  stripe: { subscriptions: { retrieve } },
}));
vi.mock('../../subscription/homeowner-provider-state', () => ({
  syncHomeownerProviderState: syncHomeowner,
}));
vi.mock('../../subscription/contractor-provider-state', () => ({
  syncContractorProviderState: syncContractor,
}));
beforeEach(() => {
  vi.clearAllMocks();
  retrieve.mockResolvedValue({ metadata: {} });
});

function buildChain(overrides?: {
  singleData?: unknown;
  singleError?: unknown;
}) {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const m of [
    'select',
    'insert',
    'update',
    'delete',
    'upsert',
    'eq',
    'neq',
    'or',
    'in',
    'order',
    'limit',
    'range',
    'contains',
  ]) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain.single = vi.fn().mockResolvedValue({
    data: overrides?.singleData ?? null,
    error: overrides?.singleError ?? null,
  });
  return chain;
}

vi.mock('@/lib/api/supabaseServer', () => {
  const chain = buildChain();
  mockFrom.mockReturnValue(chain);
  return { serverSupabase: { from: mockFrom } };
});

vi.mock('@mintenance/shared', () => ({
  logger: {
    info: mockLoggerInfo,
    warn: mockLoggerWarn,
    error: mockLoggerError,
  },
}));

// Mock email service to prevent dynamic import failures
vi.mock('@/lib/email-service', () => ({
  EmailService: {
    sendEmail: vi.fn().mockResolvedValue(undefined),
  },
}));

import {
  handleInvoicePaymentSucceeded,
  handleInvoicePaymentFailed,
} from '../invoice-handlers';

const USER_ID = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';

function makeInvoice(overrides?: Partial<Stripe.Invoice>): Stripe.Invoice {
  return {
    id: 'in_test_123',
    customer: 'cus_test_123',
    subscription: 'sub_test_123',
    amount_paid: 2000,
    amount_due: 2000,
    currency: 'gbp',
    ...overrides,
  } as unknown as Stripe.Invoice;
}

describe('handleInvoicePaymentSucceeded', () => {
  let mockNotify: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockNotify = vi.fn().mockResolvedValue(undefined);
  });

  it('records invoice payment in invoice_payments table', async () => {
    const chain = buildChain({
      singleData: { id: USER_ID, subscription_status: 'active' },
    });
    mockFrom.mockReturnValue(chain);

    await handleInvoicePaymentSucceeded(makeInvoice(), mockNotify);

    expect(mockFrom).toHaveBeenCalledWith('invoice_payments');
    expect(chain.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        invoice_id: 'in_test_123',
        user_id: USER_ID,
        status: 'paid',
        amount_paid: 2000,
      }),
      expect.objectContaining({ onConflict: 'invoice_id' })
    );
  });

  it('reactivates past_due subscription to active', async () => {
    const chain = buildChain({
      singleData: { id: USER_ID, subscription_status: 'past_due' },
    });
    mockFrom.mockReturnValue(chain);

    await handleInvoicePaymentSucceeded(makeInvoice(), mockNotify);

    expect(chain.update).toHaveBeenCalledWith(
      expect.objectContaining({ subscription_status: 'active' })
    );
    expect(mockNotify).toHaveBeenCalledWith(
      USER_ID,
      'Subscription Reactivated',
      expect.stringContaining('fully active'),
      'subscription_reactivated'
    );
  });

  it('does not reactivate if subscription is already active', async () => {
    const chain = buildChain({
      singleData: { id: USER_ID, subscription_status: 'active' },
    });
    mockFrom.mockReturnValue(chain);

    await handleInvoicePaymentSucceeded(makeInvoice(), mockNotify);

    // update should only be called once (for the upsert chain, not for subscription reactivation)
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it('returns early when customer ID is missing', async () => {
    await handleInvoicePaymentSucceeded(
      makeInvoice({ customer: undefined as unknown as string }),
      mockNotify
    );

    expect(mockLoggerWarn).toHaveBeenCalledWith(
      'Invoice missing customer ID',
      expect.any(Object)
    );
  });

  it('fails so Stripe retries when the customer profile lookup errors', async () => {
    const chain = buildChain({
      singleData: null,
      singleError: { message: 'not found' },
    });
    mockFrom.mockReturnValue(chain);

    await expect(
      handleInvoicePaymentSucceeded(makeInvoice(), mockNotify)
    ).rejects.toThrow('Failed to load invoice customer profile');

    expect(mockLoggerError).toHaveBeenCalledWith(
      'Failed to load invoice customer profile',
      expect.any(Object),
      expect.objectContaining({ customerId: 'cus_test_123' })
    );
  });

  it('handles customer as object with id', async () => {
    const chain = buildChain({
      singleData: { id: USER_ID, subscription_status: 'active' },
    });
    mockFrom.mockReturnValue(chain);

    const invoice = makeInvoice({
      customer: { id: 'cus_object_123' } as unknown as string,
    });
    await handleInvoicePaymentSucceeded(invoice, mockNotify);

    expect(chain.eq).toHaveBeenCalledWith(
      'stripe_customer_id',
      'cus_object_123'
    );
  });

  // The webhook endpoint's dashboard-pinned api_version decides which
  // shape arrives: top-level invoice.subscription (pre-2025-03-31.basil)
  // or invoice.parent.subscription_details (basil and later). Both must
  // resolve, or subscription payments stop being linked to subscriptions.
  it('records the subscription id from the legacy top-level field (pre-basil payloads)', async () => {
    const chain = buildChain({
      singleData: { id: USER_ID, subscription_status: 'active' },
    });
    mockFrom.mockReturnValue(chain);

    await handleInvoicePaymentSucceeded(makeInvoice(), mockNotify);

    expect(chain.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ subscription_id: 'sub_test_123' }),
      expect.anything()
    );
  });

  it('records the subscription id from invoice.parent.subscription_details (basil+ payloads)', async () => {
    const chain = buildChain({
      singleData: { id: USER_ID, subscription_status: 'active' },
    });
    mockFrom.mockReturnValue(chain);

    const invoice = makeInvoice({
      subscription: undefined,
      parent: {
        type: 'subscription_details',
        quote_details: null,
        subscription_details: {
          subscription: 'sub_parent_456',
          metadata: null,
        },
      },
    } as unknown as Partial<Stripe.Invoice>);

    await handleInvoicePaymentSucceeded(invoice, mockNotify);

    expect(chain.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ subscription_id: 'sub_parent_456' }),
      expect.anything()
    );
  });
});

describe('handleInvoicePaymentFailed', () => {
  let mockNotify: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockNotify = vi.fn().mockResolvedValue(undefined);
  });

  it('records failed invoice payment', async () => {
    const chain = buildChain({
      singleData: { id: USER_ID, email: 'user@test.com', role: 'homeowner' },
    });
    mockFrom.mockReturnValue(chain);

    await handleInvoicePaymentFailed(
      makeInvoice({ amount_due: 3000 }),
      mockNotify
    );

    expect(mockFrom).toHaveBeenCalledWith('invoice_payments');
    expect(chain.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        invoice_id: 'in_test_123',
        user_id: USER_ID,
        status: 'failed',
        amount_paid: 0,
        amount_due: 3000,
      }),
      expect.objectContaining({ onConflict: 'invoice_id' })
    );
  });

  it('updates subscription to past_due when subscription exists', async () => {
    const chain = buildChain({
      singleData: { id: USER_ID, email: 'user@test.com', role: 'homeowner' },
    });
    mockFrom.mockReturnValue(chain);

    await handleInvoicePaymentFailed(
      makeInvoice({ subscription: 'sub_123' }),
      mockNotify
    );

    expect(chain.update).toHaveBeenCalledWith(
      expect.objectContaining({ subscription_status: 'past_due' })
    );
  });

  it('marks contractor_subscriptions past_due when user is contractor', async () => {
    const chain = buildChain({
      singleData: { id: USER_ID, email: 'user@test.com', role: 'contractor' },
    });
    mockFrom.mockReturnValue(chain);

    await handleInvoicePaymentFailed(
      makeInvoice({ subscription: 'sub_123' }),
      mockNotify
    );

    expect(mockFrom).toHaveBeenCalledWith('contractor_subscriptions');
    expect(chain.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'past_due' })
    );
    expect(chain.eq).toHaveBeenCalledWith('stripe_subscription_id', 'sub_123');
    // Only live-ish rows are demoted — a canceled sub must not resurrect.
    expect(chain.in).toHaveBeenCalledWith('status', [
      'active',
      'trial',
      'past_due',
    ]);
  });

  it('demotes contractor tier from a basil+ payload (subscription id under invoice.parent)', async () => {
    const chain = buildChain({
      singleData: { id: USER_ID, email: 'user@test.com', role: 'contractor' },
    });
    mockFrom.mockReturnValue(chain);

    await handleInvoicePaymentFailed(
      makeInvoice({
        subscription: undefined,
        parent: {
          type: 'subscription_details',
          quote_details: null,
          subscription_details: {
            subscription: 'sub_parent_456',
            metadata: null,
          },
        },
      } as unknown as Partial<Stripe.Invoice>),
      mockNotify
    );

    expect(mockFrom).toHaveBeenCalledWith('contractor_subscriptions');
    expect(chain.eq).toHaveBeenCalledWith(
      'stripe_subscription_id',
      'sub_parent_456'
    );
  });

  it('sends in-app notification', async () => {
    const chain = buildChain({
      singleData: { id: USER_ID, email: 'user@test.com', role: 'homeowner' },
    });
    mockFrom.mockReturnValue(chain);

    await handleInvoicePaymentFailed(makeInvoice(), mockNotify);

    expect(mockNotify).toHaveBeenCalledWith(
      USER_ID,
      'Payment Failed',
      expect.stringContaining('unable to process your subscription payment'),
      'invoice_payment_failed'
    );
  });

  it('returns early when customer ID is missing', async () => {
    await handleInvoicePaymentFailed(
      makeInvoice({ customer: undefined as unknown as string }),
      mockNotify
    );

    expect(mockLoggerWarn).toHaveBeenCalledWith(
      'Invoice missing customer ID',
      expect.any(Object)
    );
  });
});

describe('Stripe subscription trial renewals', () => {
  const linked = {
    metadata: { dbSubscriptionId: 'ref' },
    customer: 'cus_test_123',
    latest_invoice: 'in_test_123',
  };
  it('records an initial zero receipt without starting or reactivating a trial', async () => {
    const chain = buildChain({
      singleData: {
        id: USER_ID,
        role: 'contractor',
        subscription_status: 'past_due',
      },
    });
    mockFrom.mockReturnValue(chain);
    await handleInvoicePaymentSucceeded(
      makeInvoice({ amount_paid: 0, amount_due: 0 }),
      vi.fn()
    );
    expect(chain.upsert).toHaveBeenCalled();
    expect(retrieve).not.toHaveBeenCalled();
    expect(chain.update).not.toHaveBeenCalled();
  });
  it.each(['homeowner', 'contractor'])(
    'reconciles failed and recovered renewals for %s',
    async (role) => {
      const sync = role === 'homeowner' ? syncHomeowner : syncContractor;
      const chain = buildChain({
        singleData: {
          id: USER_ID,
          role,
          email: 'holder@example.test',
          subscription_status: 'past_due',
        },
      });
      mockFrom.mockReturnValue(chain);
      retrieve.mockResolvedValue(linked);
      sync
        .mockResolvedValueOnce({ isCurrent: true, status: 'past_due' })
        .mockResolvedValueOnce({ isCurrent: true, status: 'active' });
      const notify = vi.fn();
      await handleInvoicePaymentFailed(makeInvoice(), notify);
      expect(sync).toHaveBeenCalledWith(linked, USER_ID);
      expect(notify).toHaveBeenCalledWith(
        USER_ID,
        'Payment Failed',
        expect.any(String),
        'invoice_payment_failed'
      );
      await handleInvoicePaymentSucceeded(makeInvoice(), notify);
      expect(sync).toHaveBeenCalledTimes(2);
      expect(notify).toHaveBeenCalledWith(
        USER_ID,
        'Subscription Reactivated',
        expect.any(String),
        'subscription_reactivated'
      );
      expect(chain.update).not.toHaveBeenCalled();
    }
  );
  it.each(['active', 'canceled', 'trial'])(
    'ignores a late failure after the subscription became %s',
    async (status) => {
      const chain = buildChain({
        singleData: { id: USER_ID, role: 'homeowner' },
      });
      mockFrom.mockReturnValue(chain);
      retrieve.mockResolvedValue(linked);
      syncHomeowner.mockResolvedValue({ isCurrent: true, status });
      const notify = vi.fn();
      await handleInvoicePaymentFailed(makeInvoice(), notify);
      expect(chain.update).not.toHaveBeenCalled();
      expect(chain.upsert).not.toHaveBeenCalled();
      expect(notify).not.toHaveBeenCalled();
    }
  );
});
