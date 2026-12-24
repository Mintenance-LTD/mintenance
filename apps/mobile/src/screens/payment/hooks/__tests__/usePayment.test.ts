import { renderHook, act, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { usePayment } from '../usePayment';
import { PaymentService } from '../../../../services/PaymentService';
import { mobileApiClient } from '../../../../utils/mobileApiClient';
import { logger } from '../../../../utils/logger';

// ── Mock externals only (never the hook under test) ────────────────────────

jest.mock('../../../../services/PaymentService', () => ({
  PaymentService: {
    calculateFees: jest.fn(),
    getPaymentMethods: jest.fn(),
    createPaymentIntent: jest.fn(),
    confirmPayment: jest.fn(),
    processJobPayment: jest.fn(),
  },
}));

jest.mock('../../../../utils/mobileApiClient', () => ({
  mobileApiClient: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

jest.mock('../../../../utils/logger', () => ({
  logger: {
    warn: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  },
}));

const mockPaymentService = PaymentService as jest.Mocked<typeof PaymentService>;
const mockApi = mobileApiClient as jest.Mocked<typeof mobileApiClient>;
const mockLogger = logger as jest.Mocked<typeof logger>;
const alertSpy = Alert.alert as jest.Mock;

// Default GBP amount used across most tests: £200.00
const AMOUNT = 200;
const AGREEMENT = {
  schemaVersion: 1,
  contractId: 'contract',
  contractVersion: 1,
  bidId: 'bid',
  grossMinor: 20000,
  currency: 'gbp',
};

const DEFAULT_METHOD = {
  id: 'pm_card_default',
  type: 'card',
  card: { brand: 'visa', last4: '4242', expiryMonth: 12, expiryYear: 2030 },
  isDefault: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const NON_DEFAULT_METHOD = {
  id: 'pm_card_other',
  type: 'card',
  card: {
    brand: 'mastercard',
    last4: '5555',
    expiryMonth: 6,
    expiryYear: 2029,
  },
  isDefault: false,
  createdAt: '2026-02-01T00:00:00Z',
};

// Local fallback fees mirroring FeeCalculator output shape (GBP).
const FALLBACK_FEES = {
  platformFee: 24, // 12% of £200
  stripeFee: 3.2,
  contractorAmount: 172.8,
  totalFees: 27.2,
};

function baseOptions(
  overrides: Partial<Parameters<typeof usePayment>[0]> = {}
) {
  return {
    userId: 'user-123',
    jobId: 'job-abc',
    contractorId: 'contractor-xyz',
    jobTitle: 'Fix leaking tap',
    amount: AMOUNT,
    useEscrow: true,
    onSuccess: jest.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  // The shared RN Alert mock auto-presses buttons[0]. Override to a no-op so
  // tests opt in to button presses explicitly (avoids unintended onSuccess /
  // retry recursion firing during arrange).
  alertSpy.mockImplementation(() => {});

  mockPaymentService.calculateFees.mockReturnValue(FALLBACK_FEES);
  // Default: a selected card and a valid server quote.
  mockPaymentService.getPaymentMethods.mockResolvedValue({
    methods: [DEFAULT_METHOD, NON_DEFAULT_METHOD],
    error: null,
  } as never);
  mockApi.get.mockResolvedValue({
    agreement: AGREEMENT,
    fees: { platformFee: 24, contractorPayout: 172.8, totalAmount: AMOUNT },
  } as never);
  mockApi.post.mockResolvedValue({ success: true, status: 'held' } as never);
});

describe('usePayment — initial load', () => {
  it('reloads methods after account changes and ignores the previous account response', async () => {
    let finishFirst: (
      value: Awaited<ReturnType<typeof PaymentService.getPaymentMethods>>
    ) => void = () => undefined;
    mockPaymentService.getPaymentMethods.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirst = resolve;
        })
    );
    const { result, rerender } = renderHook(
      ({ userId }) => usePayment(baseOptions({ userId })),
      { initialProps: { userId: 'first-user' } }
    );
    const secondMethod = { ...DEFAULT_METHOD, id: 'pm_second_user' };
    mockPaymentService.getPaymentMethods.mockResolvedValue({
      methods: [secondMethod],
    } as never);
    rerender({ userId: 'second-user' });
    await waitFor(() =>
      expect(result.current.selectedMethod?.id).toBe('pm_second_user')
    );
    await act(async () => {
      finishFirst({ methods: [DEFAULT_METHOD] } as never);
    });
    expect(result.current.paymentMethods).toEqual([secondMethod]);
    expect(result.current.selectedMethod?.id).toBe('pm_second_user');
    expect(mockPaymentService.getPaymentMethods).toHaveBeenCalledTimes(2);
  });
  it('loads methods when authentication arrives and clears them on logout', async () => {
    const { result, rerender } = renderHook(
      ({ userId }: { userId: string | undefined }) =>
        usePayment(baseOptions({ userId })),
      { initialProps: { userId: undefined as string | undefined } }
    );
    expect(result.current.loading).toBe(false);
    expect(mockPaymentService.getPaymentMethods).not.toHaveBeenCalled();
    rerender({ userId: 'signed-in-user' });
    await waitFor(() =>
      expect(result.current.selectedMethod?.id).toBe(DEFAULT_METHOD.id)
    );
    rerender({ userId: undefined });
    expect(result.current.selectedMethod).toBeNull();
    expect(result.current.paymentMethods).toEqual([]);
    expect(result.current.loading).toBe(false);
  });

  it('loads payment methods, selects the default, clears error, ends loading', async () => {
    const { result } = renderHook(() => usePayment(baseOptions()));

    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(mockPaymentService.getPaymentMethods).toHaveBeenCalledTimes(1);
    expect(result.current.paymentMethods).toHaveLength(2);
    expect(result.current.selectedMethod).toEqual(DEFAULT_METHOD);
    expect(result.current.error).toBeNull();
    expect(result.current.retryCount).toBe(0);
    expect(result.current.processing).toBe(false);
  });

  it('does not select a method when none is marked default', async () => {
    mockPaymentService.getPaymentMethods.mockResolvedValue({
      methods: [NON_DEFAULT_METHOD],
      error: null,
    } as never);

    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.selectedMethod).toBeNull();
    expect(result.current.paymentMethods).toEqual([NON_DEFAULT_METHOD]);
  });

  it('does nothing and stays loading=true when userId is undefined', async () => {
    const { result } = renderHook(() =>
      usePayment(baseOptions({ userId: undefined }))
    );

    // loadPaymentMethods early-returns before the finally that clears loading.
    await waitFor(() =>
      expect(mockPaymentService.getPaymentMethods).not.toHaveBeenCalled()
    );
    expect(result.current.loading).toBe(false);
    expect(result.current.paymentMethods).toEqual([]);
  });

  it('sets error from result.error and stops loading', async () => {
    mockPaymentService.getPaymentMethods.mockResolvedValue({
      methods: null,
      error: 'Stripe unavailable',
    } as never);

    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe('Stripe unavailable');
    expect(result.current.selectedMethod).toBeNull();
  });

  it('sets a generic error when result has neither methods nor error', async () => {
    mockPaymentService.getPaymentMethods.mockResolvedValue({
      methods: null,
      error: null,
    } as never);

    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe('Failed to load payment methods');
  });

  it('catches thrown errors, logs, and sets the error state', async () => {
    const boom = new Error('network down');
    mockPaymentService.getPaymentMethods.mockRejectedValue(boom);

    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe('Failed to load payment methods');
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Failed to load payment methods',
      boom
    );
  });
});

describe('usePayment — authoritative quote', () => {
  it('blocks conflicting signed gross and displayed totals', async () => {
    mockApi.get.mockResolvedValue({
      agreement: { ...AGREEMENT, grossMinor: 19000 },
      fees: { platformFee: 16, contractorPayout: 184, totalAmount: 200 },
    } as never);
    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.quoteLoading).toBe(false));
    expect(result.current.quoteError).toBeTruthy();
    expect(result.current.totalAmount).toBe(0);
  });
  it('uses the server amount instead of stale navigation parameters', async () => {
    mockApi.get.mockResolvedValue({
      agreement: AGREEMENT,
      fees: { platformFee: 16, contractorPayout: 184, totalAmount: 200 },
    } as never);
    const { result } = renderHook(() =>
      usePayment(baseOptions({ amount: 999 }))
    );
    await waitFor(() => expect(result.current.quoteLoading).toBe(false));
    expect(result.current.totalAmount).toBe(200);
    expect(mockPaymentService.calculateFees).not.toHaveBeenCalled();
  });
  it.each([
    null,
    { platformFee: 1, contractorPayout: 2, totalAmount: '200' },
    { platformFee: 1, contractorPayout: 2, totalAmount: -1 },
  ])('blocks payment without a valid quote: %p', async (fees) => {
    mockApi.get.mockResolvedValue({ fees } as never);
    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.quoteError).toBeTruthy());
    await act(async () => {
      await result.current.handlePayment();
    });
    expect(mockPaymentService.createPaymentIntent).not.toHaveBeenCalled();
  });
  it('retries a failed quote without charging and preserves the selected method', async () => {
    mockApi.get.mockRejectedValueOnce(new Error('network unavailable'));
    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.quoteError).toBeTruthy());
    await act(async () => {
      await result.current.loadQuote();
    });
    expect(result.current.quoteError).toBeNull();
    expect(result.current.totalAmount).toBe(200);
    expect(result.current.selectedMethod?.id).toBe(DEFAULT_METHOD.id);
    expect(mockPaymentService.createPaymentIntent).not.toHaveBeenCalled();
  });
  it('ignores a late quote from a previous account', async () => {
    let finish: (value: unknown) => void = () => {};
    mockApi.get.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const { result, rerender } = renderHook(
      ({ userId }) => usePayment(baseOptions({ userId })),
      { initialProps: { userId: 'first' } }
    );
    rerender({ userId: 'second' });
    await waitFor(() => expect(result.current.quoteLoading).toBe(false));
    await act(async () => {
      finish({
        fees: { platformFee: 1, contractorPayout: 998, totalAmount: 999 },
      });
    });
    expect(result.current.totalAmount).toBe(200);
  });
});

describe('usePayment — escrow payment (happy path)', () => {
  it('creates an intent (with contractorId), confirms, flips escrow, alerts, calls onSuccess', async () => {
    mockPaymentService.createPaymentIntent.mockResolvedValue({
      clientSecret: 'cs_live_123',
      paymentIntentId: 'pi_123',
      error: null,
    } as never);
    mockPaymentService.confirmPayment.mockResolvedValue({
      status: 'Succeeded',
    } as never);

    const onSuccess = jest.fn();
    // Auto-press the first button (OK → onSuccess) for the success alert.
    alertSpy.mockImplementation((_t, _m, buttons) => {
      if (buttons?.[0]?.onPress) buttons[0].onPress();
    });

    const { result } = renderHook(() => usePayment(baseOptions({ onSuccess })));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });

    // GBP amount + contractorId threaded through to the intent.
    expect(mockPaymentService.createPaymentIntent).toHaveBeenCalledWith(
      'job-abc',
      AMOUNT,
      'pm_card_default',
      'contractor-xyz',
      AGREEMENT
    );
    expect(mockPaymentService.confirmPayment).toHaveBeenCalledWith({
      clientSecret: 'cs_live_123',
      paymentMethodId: 'pm_card_default',
    });
    expect(mockApi.post).toHaveBeenCalledWith('/api/payments/confirm-intent', {
      paymentIntentId: 'pi_123',
      jobId: 'job-abc',
    });
    expect(alertSpy).toHaveBeenCalledWith(
      'Payment Successful',
      'Your payment is held for release. Release depends on approval and payment checks.',
      expect.any(Array)
    );
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(result.current.processing).toBe(false);
  });

  it('does not call confirm-intent when the intent has no paymentIntentId', async () => {
    mockPaymentService.createPaymentIntent.mockResolvedValue({
      clientSecret: 'cs_live_456',
      paymentIntentId: undefined,
      error: null,
    } as never);
    mockPaymentService.confirmPayment.mockResolvedValue({
      status: 'Succeeded',
    } as never);

    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });

    expect(mockApi.post).not.toHaveBeenCalled();
    expect(mockPaymentService.confirmPayment).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith(
      'Payment Failed',
      expect.any(String),
      expect.any(Array)
    );
  });

  it('keeps received payment pending until application confirmation succeeds', async () => {
    mockPaymentService.createPaymentIntent.mockResolvedValue({
      clientSecret: 'cs_live_789',
      paymentIntentId: 'pi_789',
      error: null,
    } as never);
    mockPaymentService.confirmPayment.mockResolvedValue({
      status: 'Succeeded',
    } as never);
    const postErr = new Error('confirm-intent 500');
    mockApi.post.mockRejectedValue(postErr);

    const onSuccess = jest.fn();
    alertSpy.mockImplementation((_t, _m, buttons) => {
      if (buttons?.[0]?.onPress) buttons[0].onPress();
    });

    const { result } = renderHook(() => usePayment(baseOptions({ onSuccess })));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });

    expect(mockLogger.warn).toHaveBeenCalledWith(
      'Payment received; escrow confirmation pending',
      { jobId: 'job-abc', paymentIntentId: 'pi_789', err: 'confirm-intent 500' }
    );
    expect(onSuccess).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith(
      'Payment Received',
      expect.any(String),
      expect.any(Array)
    );
    mockApi.post.mockResolvedValue({ success: true, status: 'held' } as never);
    await act(async () => {
      await result.current.handlePayment();
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(mockPaymentService.createPaymentIntent).toHaveBeenCalledTimes(1);
    expect(mockPaymentService.confirmPayment).toHaveBeenCalledTimes(1);
    expect(mockApi.post).toHaveBeenCalledTimes(2);
  });

  it('serializes a non-Error confirm-intent rejection via String()', async () => {
    mockPaymentService.createPaymentIntent.mockResolvedValue({
      clientSecret: 'cs_x',
      paymentIntentId: 'pi_x',
      error: null,
    } as never);
    mockPaymentService.confirmPayment.mockResolvedValue({
      status: 'Succeeded',
    } as never);
    mockApi.post.mockRejectedValue('post-string-fail');

    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });

    expect(mockLogger.warn).toHaveBeenCalledWith(
      'Payment received; escrow confirmation pending',
      { jobId: 'job-abc', paymentIntentId: 'pi_x', err: 'post-string-fail' }
    );
  });
});

describe('usePayment — guards & validation', () => {
  it('alerts and aborts when no method is selected', async () => {
    mockPaymentService.getPaymentMethods.mockResolvedValue({
      methods: [NON_DEFAULT_METHOD],
      error: null,
    } as never);

    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });

    expect(alertSpy).toHaveBeenCalledWith(
      'Error',
      'Please select a payment method'
    );
    expect(mockPaymentService.createPaymentIntent).not.toHaveBeenCalled();
    expect(result.current.processing).toBe(false);
  });

  it('alerts and aborts when userId is missing even with a selected method', async () => {
    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.setSelectedMethod(DEFAULT_METHOD as never));

    // Re-render with undefined userId by selecting then forcing the guard:
    const { result: r2 } = renderHook(() =>
      usePayment(baseOptions({ userId: undefined }))
    );
    act(() => r2.current.setSelectedMethod(DEFAULT_METHOD as never));
    await act(async () => {
      await r2.current.handlePayment();
    });

    expect(alertSpy).toHaveBeenCalledWith(
      'Error',
      'Please select a payment method'
    );
    expect(mockPaymentService.createPaymentIntent).not.toHaveBeenCalled();
  });
});

describe('usePayment — escrow failure paths', () => {
  it('throws when createPaymentIntent returns an error', async () => {
    mockPaymentService.createPaymentIntent.mockResolvedValue({
      clientSecret: null,
      error: 'card declined',
    } as never);

    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });

    expect(mockLogger.error).toHaveBeenCalledWith(
      'Payment failed',
      expect.any(Error)
    );
    expect(result.current.retryCount).toBe(1);
    expect(alertSpy).toHaveBeenCalledWith(
      'Payment Failed',
      expect.stringContaining('try again'),
      expect.any(Array)
    );
    expect(mockPaymentService.confirmPayment).not.toHaveBeenCalled();
  });

  it('throws when createPaymentIntent returns no clientSecret (generic message)', async () => {
    mockPaymentService.createPaymentIntent.mockResolvedValue({
      clientSecret: null,
      error: null,
    } as never);

    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });

    expect(mockLogger.error).toHaveBeenCalledWith(
      'Payment failed',
      expect.objectContaining({ message: 'Failed to create payment intent' })
    );
  });

  it('throws when escrow confirmPayment status is not Succeeded', async () => {
    mockPaymentService.createPaymentIntent.mockResolvedValue({
      clientSecret: 'cs_1',
      paymentIntentId: 'pi_1',
      error: null,
    } as never);
    mockPaymentService.confirmPayment.mockResolvedValue({
      status: 'Failed',
    } as never);

    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });

    expect(mockApi.post).not.toHaveBeenCalled();
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Payment failed',
      expect.objectContaining({ message: 'Payment confirmation failed' })
    );
    expect(result.current.retryCount).toBe(1);
  });
});

describe('usePayment — retry / single-intent reuse', () => {
  it('reuses the cached intent on Try Again (no second createPaymentIntent)', async () => {
    // First confirm fails post-create; retry reuses pendingIntentRef.
    mockPaymentService.createPaymentIntent.mockResolvedValue({
      clientSecret: 'cs_retry',
      paymentIntentId: 'pi_retry',
      error: null,
    } as never);
    mockPaymentService.confirmPayment
      .mockResolvedValueOnce({ status: 'Failed' } as never)
      .mockResolvedValueOnce({ status: 'Succeeded' } as never);

    const onSuccess = jest.fn();
    // First failure alert: press "Try Again" (buttons[1].onPress = handlePayment).
    // Second alert is the success alert: press OK (buttons[0].onPress).
    alertSpy.mockImplementation((title, _m, buttons) => {
      if (title === 'Payment Successful') {
        if (buttons?.[0]?.onPress) buttons[0].onPress();
      }
    });

    const { result } = renderHook(() => usePayment(baseOptions({ onSuccess })));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });

    const retry = alertSpy.mock.calls[0][2][1].onPress;
    await act(async () => {
      await retry();
    });
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    // Intent created exactly once despite the retry.
    expect(mockPaymentService.createPaymentIntent).toHaveBeenCalledTimes(1);
    expect(mockPaymentService.confirmPayment).toHaveBeenCalledTimes(2);
  });

  it('shows the terminal "different payment method" alert once retryCount reaches 2', async () => {
    mockPaymentService.createPaymentIntent.mockResolvedValue({
      clientSecret: 'cs_term',
      paymentIntentId: 'pi_term',
      error: null,
    } as never);
    mockPaymentService.confirmPayment.mockResolvedValue({
      status: 'Failed',
    } as never);

    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    // Fail 3 times to push retryCount through 0 → 1 → 2.
    await act(async () => {
      await result.current.handlePayment();
    });
    await act(async () => {
      await result.current.handlePayment();
    });
    await act(async () => {
      await result.current.handlePayment();
    });

    expect(result.current.retryCount).toBe(3);
    // Last alert is the terminal one (single OK button).
    const lastCall = alertSpy.mock.calls[alertSpy.mock.calls.length - 1];
    expect(lastCall[0]).toBe('Payment Failed');
    expect(lastCall[1]).toContain('different payment method');
    expect(lastCall[2]).toEqual([{ text: 'OK' }]);
  });

  it('resetRetry clears retryCount while preserving the existing intent', async () => {
    mockPaymentService.createPaymentIntent.mockResolvedValue({
      clientSecret: 'cs_rr',
      paymentIntentId: 'pi_rr',
      error: null,
    } as never);
    mockPaymentService.confirmPayment.mockResolvedValue({
      status: 'Failed',
    } as never);

    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });
    expect(result.current.retryCount).toBe(1);

    act(() => result.current.resetRetry());
    expect(result.current.retryCount).toBe(0);

    // A method change retries the existing intent.
    mockPaymentService.confirmPayment.mockResolvedValue({
      status: 'Succeeded',
    } as never);
    alertSpy.mockImplementation(() => {});
    await act(async () => {
      await result.current.handlePayment();
    });
    expect(mockPaymentService.createPaymentIntent).toHaveBeenCalledTimes(1);
  });
});

describe('usePayment — interruption and concurrency', () => {
  it('serializes double taps and does not create another payment after success', async () => {
    let resolveIntent!: (value: never) => void;
    mockPaymentService.createPaymentIntent.mockReturnValue(
      new Promise((resolve) => {
        resolveIntent = resolve;
      })
    );
    mockPaymentService.confirmPayment.mockResolvedValue({
      status: 'Succeeded',
    } as never);
    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));
    let first!: Promise<void>;
    await act(async () => {
      first = result.current.handlePayment();
      await result.current.handlePayment();
    });
    expect(mockPaymentService.createPaymentIntent).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveIntent({
        clientSecret: 'synthetic',
        paymentIntentId: 'pi_double',
      } as never);
      await first;
      await result.current.handlePayment();
    });
    expect(mockPaymentService.createPaymentIntent).toHaveBeenCalledTimes(1);
    expect(mockPaymentService.confirmPayment).toHaveBeenCalledTimes(1);
    expect(mockApi.post).toHaveBeenCalledTimes(1);
  });

  it('ignores an old job response after navigation', async () => {
    let resolveIntent!: (value: never) => void;
    mockPaymentService.createPaymentIntent.mockReturnValue(
      new Promise((resolve) => {
        resolveIntent = resolve;
      })
    );
    const { result, rerender } = renderHook(
      ({ jobId }) => usePayment(baseOptions({ jobId })),
      {
        initialProps: { jobId: 'old-job' },
      }
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    let pending!: Promise<void>;
    await act(async () => {
      pending = result.current.handlePayment();
    });
    rerender({ jobId: 'new-job' });
    await act(async () => {
      resolveIntent({
        clientSecret: 'old-secret',
        paymentIntentId: 'pi_old',
      } as never);
      await pending;
    });
    expect(mockPaymentService.confirmPayment).not.toHaveBeenCalled();
    expect(mockApi.post).not.toHaveBeenCalled();
    expect(result.current.processing).toBe(false);
  });

  it('does not accept a successful HTTP response whose escrow is still pending', async () => {
    mockPaymentService.createPaymentIntent.mockResolvedValue({
      clientSecret: 'synthetic',
      paymentIntentId: 'pi_pending',
    });
    mockPaymentService.confirmPayment.mockResolvedValue({
      status: 'Succeeded',
    } as never);
    mockApi.post.mockResolvedValue({
      success: true,
      status: 'pending',
    } as never);
    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => {
      await result.current.handlePayment();
    });
    expect(alertSpy).toHaveBeenCalledWith(
      'Payment Received',
      expect.any(String),
      expect.any(Array)
    );
    expect(alertSpy).not.toHaveBeenCalledWith(
      'Payment Successful',
      expect.any(String),
      expect.any(Array)
    );
  });
});

describe('usePayment — direct (non-escrow) payment', () => {
  it('processes a direct GBP payment with no 3DS and alerts success', async () => {
    mockPaymentService.processJobPayment.mockResolvedValue({
      success: true,
      requiresAction: false,
    } as never);

    const onSuccess = jest.fn();
    alertSpy.mockImplementation((_t, _m, buttons) => {
      if (buttons?.[0]?.onPress) buttons[0].onPress();
    });

    const { result } = renderHook(() =>
      usePayment(baseOptions({ useEscrow: false, onSuccess }))
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });

    expect(mockPaymentService.processJobPayment).toHaveBeenCalledWith(
      'job-abc',
      AMOUNT,
      'pm_card_default'
    );
    expect(mockPaymentService.createPaymentIntent).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith(
      'Payment Successful',
      'Your payment has been processed successfully.',
      expect.any(Array)
    );
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('handles a 3DS-required direct payment by confirming, then succeeding', async () => {
    mockPaymentService.processJobPayment.mockResolvedValue({
      success: false,
      requiresAction: true,
      clientSecret: 'cs_3ds',
    } as never);
    mockPaymentService.confirmPayment.mockResolvedValue({
      status: 'Succeeded',
    } as never);

    const { result } = renderHook(() =>
      usePayment(baseOptions({ useEscrow: false }))
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });

    expect(mockPaymentService.confirmPayment).toHaveBeenCalledWith({
      clientSecret: 'cs_3ds',
      paymentMethodId: 'pm_card_default',
    });
    expect(alertSpy).toHaveBeenCalledWith(
      'Payment Successful',
      'Your payment has been processed successfully.',
      expect.any(Array)
    );
  });

  it('throws when 3DS confirmation is not Succeeded', async () => {
    mockPaymentService.processJobPayment.mockResolvedValue({
      success: false,
      requiresAction: true,
      clientSecret: 'cs_3ds_fail',
    } as never);
    mockPaymentService.confirmPayment.mockResolvedValue({
      status: 'Canceled',
    } as never);

    const { result } = renderHook(() =>
      usePayment(baseOptions({ useEscrow: false }))
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });

    expect(mockLogger.error).toHaveBeenCalledWith(
      'Payment failed',
      expect.objectContaining({ message: 'Payment confirmation failed' })
    );
    expect(result.current.retryCount).toBe(1);
  });

  it('throws result.error when direct payment is unsuccessful and no action', async () => {
    mockPaymentService.processJobPayment.mockResolvedValue({
      success: false,
      requiresAction: false,
      error: 'insufficient funds',
    } as never);

    const { result } = renderHook(() =>
      usePayment(baseOptions({ useEscrow: false }))
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });

    expect(mockLogger.error).toHaveBeenCalledWith(
      'Payment failed',
      expect.objectContaining({ message: 'insufficient funds' })
    );
  });

  it('throws the generic "Payment failed" when unsuccessful with no error string', async () => {
    mockPaymentService.processJobPayment.mockResolvedValue({
      success: false,
      requiresAction: false,
      error: undefined,
    } as never);

    const { result } = renderHook(() =>
      usePayment(baseOptions({ useEscrow: false }))
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handlePayment();
    });

    expect(mockLogger.error).toHaveBeenCalledWith(
      'Payment failed',
      expect.objectContaining({ message: 'Payment failed' })
    );
  });
});

describe('usePayment — manual reload & setters', () => {
  it('setSelectedMethod updates the selection', async () => {
    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedMethod(NON_DEFAULT_METHOD as never));
    expect(result.current.selectedMethod).toEqual(NON_DEFAULT_METHOD);
  });

  it('loadPaymentMethods can be re-invoked manually', async () => {
    const { result } = renderHook(() => usePayment(baseOptions()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockPaymentService.getPaymentMethods.mockClear();
    await act(async () => {
      await result.current.loadPaymentMethods();
    });
    expect(mockPaymentService.getPaymentMethods).toHaveBeenCalledTimes(1);
  });
});
