import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import AddPaymentMethodScreen from '../../../screens/payment-methods/AddPaymentMethodScreen';

const mockGoBack = jest.fn();
const mockPost = jest.fn();
const mockInit = jest.fn();
const mockPresent = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack }),
}));
jest.mock('../../../hooks/useScreenCaptureGuard', () => ({
  useScreenCaptureGuard: jest.fn(),
}));
jest.mock('../../../utils/mobileApiClient', () => ({
  mobileApiClient: { post: (...args: unknown[]) => mockPost(...args) },
}));
jest.mock('../../../components/ui/Toast', () => ({
  useToast: () => ({ show: jest.fn() }),
}));
jest.mock('@stripe/stripe-react-native', () => ({
  useStripe: () => ({
    initPaymentSheet: mockInit,
    presentPaymentSheet: mockPresent,
  }),
}));

describe('Add payment method navigation', () => {
  beforeEach(() => jest.clearAllMocks());

  it('allows leaving while setup is still pending', () => {
    mockPost.mockReturnValueOnce(new Promise(() => {}));
    const screen = render(<AddPaymentMethodScreen />);
    fireEvent.press(screen.getByLabelText('Go back'));
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(mockInit).not.toHaveBeenCalled();
  });

  it('allows leaving after a setup failure without presenting the sheet', async () => {
    mockPost.mockRejectedValueOnce(new Error('Setup unavailable'));
    const screen = render(<AddPaymentMethodScreen />);
    await screen.findByText('Setup unavailable');
    fireEvent.press(screen.getByLabelText('Go back'));
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(mockPresent).not.toHaveBeenCalled();
  });

  it('offers the native sheet only after successful initialization', async () => {
    mockPost.mockResolvedValueOnce({
      success: true,
      clientSecret: 'test-fixture',
    });
    mockInit.mockResolvedValueOnce({});
    const screen = render(<AddPaymentMethodScreen />);
    await screen.findByText('Continue');
    expect(screen.getByTestId('payment-method-continue')).toBeEnabled();
    expect(mockInit).toHaveBeenCalledWith(
      expect.objectContaining({
        setupIntentClientSecret: 'test-fixture',
        returnURL: 'mintenance://payment-methods/return',
      })
    );
    expect(mockPresent).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText('Go back'));
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });
});
