import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { mobileApiClient } from '../../utils/mobileApiClient';
import { VisitResponse } from '../VisitResponse';

jest.mock('../../utils/mobileApiClient', () => ({
  mobileApiClient: { post: jest.fn() },
}));

it.each([
  [{ statusCode: 409 }, /visit changed/i],
  [new Error('Offline'), /check its status/i],
] as const)(
  'requires a successful refresh before another response (%p)',
  async (cause, message) => {
    const post = jest.mocked(mobileApiClient.post);
    post.mockReset().mockRejectedValueOnce(cause);
    const reload = jest
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const screen = render(
      <VisitResponse
        id='visit'
        date='2099-11-10'
        start='09:00'
        end='10:00'
        canRespond
        onSaved={jest.fn()}
        onRefresh={reload}
      />
    );
    fireEvent.press(screen.getByText('Confirm visit'));
    await screen.findByText(message);
    expect(screen.queryByText('Confirm visit')).toBeNull();
    fireEvent.press(screen.getByText('Refresh visit'));
    await screen.findByText(/Couldn’t refresh/);
    expect(screen.queryByText('Request another time')).toBeNull();
    fireEvent.press(screen.getByText('Refresh visit'));
    await screen.findByText('Confirm visit');
    expect(post).toHaveBeenCalledTimes(1);
  }
);
