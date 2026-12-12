import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ContractorPaymentMethodsPage from '@/app/contractor/(dashboard)/subscription/payment-methods/page';
import { PaymentsSection } from '@/app/contractor/(dashboard)/settings/components/PaymentsSection';

const currentUser = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({ getCurrentUserFromCookies: currentUser }));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(path);
  },
}));
vi.mock(
  '@/app/settings/payment-methods/components/AddPaymentMethodForm',
  () => ({
    AddPaymentMethodForm: () => null,
  })
);

afterEach(cleanup);

describe('contractor billing and payouts', () => {
  it.each([null, { role: 'homeowner' }, { role: 'admin' }])(
    'keeps non-contractors out of contractor billing',
    async (user) => {
      currentUser.mockResolvedValueOnce(user);
      await expect(ContractorPaymentMethodsPage()).rejects.toThrow('/login');
    }
  );

  it('hands old bookmarks to the live payments section', async () => {
    currentUser.mockResolvedValueOnce({ role: 'contractor' });
    await expect(ContractorPaymentMethodsPage()).rejects.toThrow(
      '/contractor/settings?section=payments'
    );
  });

  it('separates payouts from billing and offers retry instead of an empty list on failure', () => {
    const props = {
      paymentMethods: [],
      loadingPaymentMethods: false,
      paymentMethodsError: true,
      showAddDialog: false,
      removingId: null,
      settingDefaultId: null,
      onRetry: vi.fn(),
      onRemoveMethod: vi.fn(),
      onShowAddDialog: vi.fn(),
      onSetDefault: vi.fn(),
      onPaymentMethodAdded: vi.fn(),
    };
    const { rerender } = render(<PaymentsSection {...props} />);
    expect(
      screen
        .getByRole('link', { name: 'Manage payouts with Stripe' })
        .getAttribute('href')
    ).toBe('/contractor/payouts/onboarding');
    expect(screen.queryByText('No payment methods added yet')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(props.onRetry).toHaveBeenCalledOnce();
    rerender(<PaymentsSection {...props} paymentMethodsError={false} />);
    expect(screen.getByText('No payment methods added yet')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
