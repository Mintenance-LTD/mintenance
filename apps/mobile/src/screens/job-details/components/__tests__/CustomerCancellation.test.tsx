import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { mobileApiClient } from '../../../../utils/mobileApiClient';
import { CustomerCancellation } from '../CustomerCancellation';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'request-id' }));
jest.mock('../../../../utils/mobileApiClient', () => ({
  mobileApiClient: { post: jest.fn(), get: jest.fn() },
}));

it('keeps the draft until explicit confirmation and prevents a second send', async () => {
  const prompt = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const post = mobileApiClient.post as jest.Mock;
  post.mockResolvedValueOnce({ message: 'Notice received' });
  const view = render(<CustomerCancellation contractId='agreement' />);
  const submit = () =>
    fireEvent.press(view.getByText('Send cancellation notice'));
  fireEvent.press(view.getByText('Write a cancellation notice'));
  const input = view.getByLabelText('Cancellation notice');
  fireEvent.changeText(input, '   ');
  submit();
  expect(prompt).not.toHaveBeenCalled();
  fireEvent.changeText(input, 'Please cancel the work.');
  submit();
  expect(post).not.toHaveBeenCalled();
  const buttons = prompt.mock.calls[0]?.[2] ?? [];
  expect(buttons.some((button) => button.style === 'cancel')).toBe(true);
  const confirm = buttons.find((button) => button.text === 'Send notice');
  await act(async () => {
    confirm?.onPress?.();
  });
  expect(post).toHaveBeenCalledWith('/api/contracts/agreement/cancellation', {
    message: 'Please cancel the work.',
    requestId: 'request-id',
  });
  expect(view.getByText('Notice received')).toBeTruthy();
  expect(view.queryByText('Send cancellation notice')).toBeNull();
  prompt.mockRestore();
});
