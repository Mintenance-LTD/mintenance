import React from 'react';
import { Linking, Text } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { contractorJobAction } from '@mintenance/shared';
import {
  PhotoFixture,
  withPhotoFixture,
} from '../../../e2e/fixtures/PhotoFixture';
import {
  getPriorityCTA,
  type CTAContext,
} from '../../screens/job-details/JobDetailsCTA';

jest.mock('../../services/JobService', () => ({ JobService: {} }));
jest.mock('../../services/PhotoUploadService', () => ({
  PhotoUploadService: {},
}));
jest.mock('../../utils/mobileApiClient', () => ({ mobileApiClient: {} }));
jest.mock('../../lib/queryClient', () => ({ queryKeys: {} }));
jest.mock('expo-splash-screen', () => ({ hideAsync: async () => {} }));
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: 'View',
  GestureDetector: 'View',
  Gesture: {
    Pan: () => ({ onBegin: () => ({ onUpdate: () => ({}) }) }),
  },
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'View' },
  useSharedValue: (value: number) => ({ value }),
  useAnimatedStyle: (create: () => object) => create(),
}));

it('leaves normal links alone and discards the standalone UI on remount', () => {
  const initial = jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
  let open: (event: { url: string }) => void;
  const remove = jest.fn();
  const listen = jest
    .spyOn(Linking, 'addEventListener')
    .mockImplementation((_name, listener) => {
      open = listener;
      return { remove };
    });
  try {
    const Host = withPhotoFixture(() => <Text>Fresh entry</Text>);
    const screen = render(<Host />);
    act(() => open({ url: 'mintenance://detox-photo-fixture?job=other' }));
    expect(screen.getByText('Fresh entry')).toBeVisible();
    act(() => open({ url: 'mintenance://detox-photo-fixture' }));
    expect(screen.getByTestId('photo-fixture')).toBeVisible();
    expect(screen.queryByText('Fresh entry')).toBeNull();
    screen.unmount();
    expect(remove).toHaveBeenCalled();
    const next = render(<Host />);
    expect(next.getByText('Fresh entry')).toBeVisible();
    expect(next.queryByTestId('photo-fixture')).toBeNull();
  } finally {
    listen.mockRestore();
    initial.mockRestore();
  }
});

it('recognises a cold standalone link on a clean device', async () => {
  const initial = jest
    .spyOn(Linking, 'getInitialURL')
    .mockResolvedValue('mintenance://detox-photo-fixture');
  const listen = jest
    .spyOn(Linking, 'addEventListener')
    .mockReturnValue({ remove: jest.fn() });
  try {
    const Host = withPhotoFixture(() => <Text>Fresh entry</Text>);
    const screen = render(<Host />);
    expect(await screen.findByTestId('photo-fixture')).toBeVisible();
    expect(screen.queryByText('Fresh entry')).toBeNull();
  } finally {
    listen.mockRestore();
    initial.mockRestore();
  }
});

it('blocks the held staging job even though its status says accepted', () => {
  const navigate = jest.fn();
  const action = contractorJobAction({
    jobStatus: 'assigned',
    contractStatus: 'accepted',
    homeownerSigned: false,
    paymentStatus: 'held',
    paymentHold: 'pending_review',
    hasBeforePhoto: false,
  });
  expect(action).toEqual({ kind: 'blocked', label: 'Payment on hold' });
  const cta = getPriorityCTA({
    job: { id: 'held-job', contractor_id: 'trade', status: 'assigned' },
    isContractor: true,
    isOwner: false,
    userId: 'trade',
    contractStatus: 'accepted',
    contractHomeownerSigned: false,
    escrowStatus: 'held',
    contractorAction: action,
    beforePhotoCount: 0,
    bidsArray: [],
    navigation: { navigate },
  } as unknown as CTAContext);
  const screen = render(<>{cta}</>);
  const review = screen.getByLabelText('Payment on hold');
  expect(review).toBeDisabled();
  expect(screen.queryByTestId('before-photos-button')).toBeNull();
  fireEvent.press(review);
  expect(navigate).not.toHaveBeenCalled();
});

it('opens the real before and after screens from standalone job actions with no upload', () => {
  const screen = render(<PhotoFixture />);
  for (const phase of ['before', 'after']) {
    if (phase === 'after')
      fireEvent.press(screen.getByTestId('photo-fixture-after'));
    const title =
      phase === 'before' ? 'Upload Before Photos' : 'Upload after photos';
    fireEvent.press(screen.getByText(title));
    expect(
      screen.getByText(
        phase === 'before'
          ? 'Document the current condition before starting work'
          : 'Document the completed work for homeowner review'
      )
    ).toBeVisible();
    expect(screen.getByLabelText('Take a photo')).toBeVisible();
    expect(screen.getByLabelText('Choose from gallery')).toBeVisible();
    expect(screen.queryByLabelText('Upload photos')).toBeNull();
    fireEvent.press(screen.getByLabelText('Go back'));
    expect(screen.getByTestId('photo-fixture')).toBeVisible();
  }
});

it('opens and cancels the standalone request form without an approval handler', () => {
  const screen = render(
    <PhotoFixture
      photos={{ before: 'file:///before.png', after: 'file:///after.png' }}
    />
  );
  fireEvent.press(screen.getByTestId('photo-fixture-review'));
  expect(screen.getByText('Before')).toBeVisible();
  expect(screen.getByText('After')).toBeVisible();
  expect(screen.getByLabelText('Approve the completed work')).toBeVisible();
  fireEvent.press(screen.getByLabelText('Request changes to the work'));
  expect(screen.getByText('What changes are needed?')).toBeVisible();
  expect(screen.getByLabelText('Submit change request').props.disabled).toBe(
    true
  );
  fireEvent.press(screen.getByText('Cancel'));
  expect(screen.getByLabelText('Request changes to the work')).toBeVisible();
});
