import React from 'react';
import { fireEvent, render, waitFor , createMockNavigation } from '../../test-utils';
import { PaymentMethodsScreen } from '../../../screens/payment-methods';
import { PaymentService } from '../../../services/PaymentService';


jest.mock('@react-native-async-storage/async-storage', () => ({
  setItem: jest.fn(() => Promise.resolve()),
  getItem: jest.fn(() => Promise.resolve(null)),
  removeItem: jest.fn(() => Promise.resolve()),
  clear: jest.fn(() => Promise.resolve()),
  multiSet: jest.fn(() => Promise.resolve()),
  multiGet: jest.fn(() => Promise.resolve([])),
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }) => children,
  SafeAreaView: ({ children }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

let mockPaymentRole = 'homeowner';
jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', role: mockPaymentRole },
  }),
}));

jest.mock('../../../services/PaymentService', () => ({
  PaymentService: {
    getPaymentMethods: jest.fn(),
    deletePaymentMethod: jest.fn(),
    setDefaultPaymentMethod: jest.fn(),
  },
}));

const mockGetPaymentMethods = PaymentService.getPaymentMethods as jest.Mock;

describe('Payment Methods Management - Critical Path', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPaymentRole = 'homeowner';
    mockGetPaymentMethods.mockResolvedValue({ methods: [] });
  });

  it('shows the saved-card empty state and payment purpose', async () => {
    const navigation = createMockNavigation();

    const { getByText, queryByText } = render(
      <PaymentMethodsScreen navigation={navigation} />
    );

    expect(getByText('Payment Method')).toBeTruthy();
    expect(getByText('Your Cards')).toBeTruthy();
    expect(getByText(/job payments through Stripe/)).toBeTruthy();
    expect(getByText(/signed agreement and payment release conditions/)).toBeTruthy();
    expect(queryByText(/held by Mintenance|pay into escrow/i)).toBeNull();

    await waitFor(() => {
      expect(getByText('No cards saved yet')).toBeTruthy();
    });

    expect(queryByText('Cash')).toBeNull();
    expect(queryByText('PayPal')).toBeNull();
    expect(queryByText('Apple Pay')).toBeNull();
  });

  it('distinguishes contractor card charges from payouts', async () => {
    mockPaymentRole = 'contractor';
    const { findByText, queryByText } = render(
      <PaymentMethodsScreen navigation={createMockNavigation()} />
    );
    expect(await findByText('No cards saved yet')).toBeTruthy();
    expect(queryByText(/Job payouts go to your Stripe Connect account/)).toBeTruthy();
    expect(queryByText(/escrow payouts/i)).toBeNull();
  });

  it('navigates to the dedicated add-card screen', async () => {
    const navigation = createMockNavigation();

    const { getByText } = render(
      <PaymentMethodsScreen navigation={navigation} />
    );

    await waitFor(() => {
      expect(getByText('Add New Card')).toBeTruthy();
    });

    fireEvent.press(getByText('Add New Card'));

    expect(navigation.navigate).toHaveBeenCalledWith('AddPaymentMethod');
  });

  it('renders saved cards returned by the payment service', async () => {
    mockGetPaymentMethods.mockResolvedValue({
      methods: [
        {
          id: 'pm_1',
          type: 'card',
          card: {
            brand: 'visa',
            last4: '4242',
            expiryMonth: 12,
            expiryYear: 2030,
          },
          isDefault: true,
          createdAt: '2026-04-01T00:00:00.000Z',
        },
      ],
    });

    const navigation = createMockNavigation();

    const { getByText } = render(
      <PaymentMethodsScreen navigation={navigation} />
    );

    await waitFor(() => {
      expect(getByText('Visa **** 4242')).toBeTruthy();
      expect(getByText('Expires 12/2030')).toBeTruthy();
      expect(getByText('Default')).toBeTruthy();
    });
  });
});
