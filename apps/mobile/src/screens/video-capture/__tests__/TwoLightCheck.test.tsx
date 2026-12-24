import React from 'react';
import { AppState } from 'react-native';
import { fireEvent, render, act, waitFor } from '@testing-library/react-native';
import * as comparison from '@mintenance/shared/wall-scan/comparison';
import { TwoLightCheck } from '../TwoLightCheck';
import {
  sampleSurface,
  removeTemporary,
} from '../../../services/walkthrough/sampleSurface';

const mockSnap = jest.fn();
const mockRecord = jest.fn();
const mockStop = jest.fn();
const mockThumb = jest.fn();
jest.mock('expo-file-system', () => ({ File: jest.fn() }));
jest.mock('expo-image-manipulator', () => ({ manipulateAsync: jest.fn() }));
jest.mock('expo-video-thumbnails', () => ({
  getThumbnailAsync: (...args: unknown[]) => mockThumb(...args),
}));
jest.mock('expo-camera', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    CameraView: React.forwardRef(
      (props: Record<string, unknown>, ref: unknown) => {
        React.useImperativeHandle(ref, () => ({
          takePictureAsync: mockSnap,
          recordAsync: mockRecord,
          stopRecording: mockStop,
        }));
        return <View {...props} testID='check-camera' />;
      }
    ),
  };
});
jest.mock('../../../services/walkthrough/sampleSurface', () => ({
  centralSquare: jest.requireActual(
    '../../../services/walkthrough/sampleSurface'
  ).centralSquare,
  sampleSurface: jest.fn(),
  removeTemporary: jest.fn(),
}));
const picture = (n: number) => ({
  uri: 'test-' + n,
  width: 1200,
  height: 1600,
});
afterEach(() => {
  jest.restoreAllMocks();
});
beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(AppState, 'currentState', {
    configurable: true,
    value: 'active',
  });
  (sampleSurface as jest.Mock).mockResolvedValue({
    warning: null,
    luma: new Uint8Array(25600).fill(87),
  });
});
function openScan() {
  const view = render(<TwoLightCheck close={jest.fn()} />);
  fireEvent.press(view.getByText('Scan a wall with video'));
  expect(view.getByTestId('check-camera').props.mute).toBe(true);
  fireEvent(view.getByTestId('check-camera'), 'cameraReady');
  fireEvent.press(view.getByText('Start scan'));
  return view;
}
it('lets the user send only a selected still and releases all other files', async () => {
  const onAssess = jest.fn();
  const view = render(
    <TwoLightCheck close={jest.fn()} onAssess={onAssess} startWithVideo />
  );
  let finish!: (value: { uri: string }) => void;
  mockRecord.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  mockThumb.mockImplementation((_uri, { time }) =>
    Promise.resolve(picture(time))
  );
  (sampleSurface as jest.Mock).mockImplementation(async (uri: string) => {
    const luma = new Uint8Array(25600).fill(150);
    luma.fill(70, 0, uri === 'test-2000' ? 8000 : 12800);
    return { luma };
  });
  const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
  try {
    fireEvent(view.getByTestId('check-camera'), 'cameraReady');
    fireEvent.press(view.getByText('Start scan'));
    now.mockReturnValue(3200);
    await act(async () => finish({ uri: 'silent-clip' }));
    expect(onAssess).not.toHaveBeenCalled();
    const buttons = view.getAllByText('Preview this photo for analysis');
    expect(buttons).toHaveLength(2);
    fireEvent.press(buttons[1]!);
    expect(onAssess).toHaveBeenCalledWith('test-2000');
    view.unmount();
    expect(removeTemporary).toHaveBeenCalledWith('silent-clip');
    expect(removeTemporary).toHaveBeenCalledWith('test-0');
    expect(removeTemporary).not.toHaveBeenCalledWith('test-2000');
  } finally {
    now.mockRestore();
  }
});
it('selects from silent video, removes duplicates and hands one frame to the lighting check', async () => {
  const p = new Uint8Array(25600).fill(130);
  p.fill(75, 0, 12800);
  (sampleSurface as jest.Mock).mockResolvedValue({ luma: p });
  mockThumb.mockImplementation((_uri, { time }) =>
    Promise.resolve(picture(time))
  );
  let finish!: (value: { uri: string }) => void;
  mockRecord.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
  try {
    const view = openScan();
    now.mockReturnValue(2200);
    await act(async () => finish({ uri: 'clip' }));
    expect(view.getByText('Review your scan')).toBeTruthy();
    expect(mockRecord).toHaveBeenCalledWith({ maxDuration: 12 });
    expect(mockSnap).not.toHaveBeenCalled();
    expect(mockThumb).toHaveBeenCalledTimes(3);
    for (const uri of ['clip', 'test-400', 'test-800'])
      expect(removeTemporary).toHaveBeenCalledWith(uri);
    fireEvent.press(view.getByText(/Check lighting here/));
    expect(view.getByText('Change the lighting')).toBeTruthy();
    expect(removeTemporary).not.toHaveBeenCalledWith('test-0');
    view.unmount();
    expect(removeTemporary).toHaveBeenCalledWith('test-0');
  } finally {
    now.mockRestore();
  }
});
it('clears a recording that finishes after the user leaves', async () => {
  let finish!: (v: { uri: string }) => void;
  mockRecord.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const view = openScan();
  fireEvent.press(view.getByText(/Stop scan/));
  expect(mockStop).toHaveBeenCalledTimes(1);
  view.unmount();
  await act(async () => finish({ uri: 'late' }));
  expect(removeTemporary).toHaveBeenCalledWith('late');
  expect(mockThumb).not.toHaveBeenCalled();
});
it.each([
  ['Change the light direction', 'Stronger guide', false],
  ['Match the wall detail', 'Fade guide', true],
] as const)(
  'offers a retake for "%s" and clears owned photos',
  async (reason, guide, unmatchedEdge) => {
    mockSnap
      .mockResolvedValueOnce(picture(1))
      .mockResolvedValueOnce(picture(11))
      .mockResolvedValueOnce(picture(2))
      .mockResolvedValueOnce(picture(12))
      .mockResolvedValueOnce(picture(22));
    const view = render(<TwoLightCheck close={jest.fn()} />);
    fireEvent(view.getByTestId('check-camera'), 'cameraReady');
    fireEvent.press(view.getByText('Capture first view'));
    await view.findByText('Change the lighting');
    fireEvent.press(view.getByText('Stronger guide'));
    expect(view.getByText('Fade guide')).toBeTruthy();
    fireEvent.press(view.getByText('Fade guide'));
    expect(sampleSurface).toHaveBeenCalledWith('test-1', {
      originX: 0,
      originY: 200,
      width: 1200,
      height: 1200,
    });
    fireEvent.press(view.getByText('Turn phone light on'));
    expect(view.getByTestId('check-camera').props.enableTorch).toBe(true);
    // Run the real exposure check on uniform frames. Exercise the separate
    // alignment guidance without requiring a full offset search per burst.
    if (unmatchedEdge) {
      jest.spyOn(comparison, 'orderedLighting').mockImplementation((a, b) => ({
        a,
        b,
        sample: { reason: 'align' },
        status: 'align',
      }));
    }
    (sampleSurface as jest.Mock).mockResolvedValue({
      luma: new Uint8Array(25600).fill(96),
    });
    fireEvent.press(view.getByText('Capture second view'));
    await view.findByText(reason, {}, { timeout: 8000 });
    expect(view.queryByTestId('check-camera')).toBeNull();
    for (const uri of ['test-11', 'test-12', 'test-22'])
      expect(removeTemporary).toHaveBeenCalledWith(uri);
    expect(removeTemporary).not.toHaveBeenCalledWith('test-2');
    fireEvent.press(view.getByText('Retake second view'));
    expect(view.getByText(guide)).toBeTruthy();
    expect(removeTemporary).toHaveBeenCalledWith('test-2');
    expect(view.getByTestId('check-camera').props.enableTorch).toBe(false);
    fireEvent.press(view.getByText('Clear both and restart'));
    expect(removeTemporary).toHaveBeenCalledWith('test-1');
    view.unmount();
    expect(removeTemporary).toHaveBeenCalledTimes(5);
  }
);
it('deletes a failed capture and allows retries', async () => {
  mockSnap.mockResolvedValueOnce(picture(3));
  (sampleSurface as jest.Mock).mockRejectedValueOnce(new Error());
  const view = render(<TwoLightCheck close={jest.fn()} />);
  fireEvent(view.getByTestId('check-camera'), 'cameraReady');
  fireEvent.press(view.getByText('Capture first view'));
  await view.findByText(/Could not read/);
  expect(removeTemporary).toHaveBeenCalledWith('test-3');
  view.unmount();
});
it('ignores late captures when leaving the camera', async () => {
  let resolve!: (value: ReturnType<typeof picture>) => void;
  mockSnap.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      })
  );
  const view = render(<TwoLightCheck close={jest.fn()} />);
  fireEvent(view.getByTestId('check-camera'), 'cameraReady');
  fireEvent.press(view.getByText('Capture first view'));
  view.unmount();
  await act(async () => resolve(picture(4)));
  await waitFor(() => expect(removeTemporary).toHaveBeenCalledWith('test-4'));
  expect(sampleSurface).not.toHaveBeenCalled();
});

it('discards a persistently dark burst', async () => {
  mockSnap
    .mockResolvedValueOnce(picture(5))
    .mockResolvedValueOnce(picture(6))
    .mockResolvedValueOnce(picture(7));
  (sampleSurface as jest.Mock).mockResolvedValue({
    warning: null,
    luma: new Uint8Array(25600),
  });
  const view = render(<TwoLightCheck close={jest.fn()} />);
  fireEvent(view.getByTestId('check-camera'), 'cameraReady');
  fireEvent.press(view.getByText('Capture first view'));
  await view.findByText(/too dark/, {}, { timeout: 3000 });
  expect(removeTemporary).toHaveBeenCalledTimes(3);
  expect(view.queryByText('Change the lighting')).toBeNull();
  view.unmount();
});

it('recovers a late well-exposed frame, stops the light and ignores duplicate taps', async () => {
  for (const id of [8, 9, 10]) mockSnap.mockResolvedValueOnce(picture(id));
  for (let i = 0; i < 2; i++)
    (sampleSurface as jest.Mock).mockResolvedValueOnce({
      luma: new Uint8Array(25600),
    });
  const view = render(<TwoLightCheck close={jest.fn()} />);
  fireEvent(view.getByTestId('check-camera'), 'cameraReady');
  fireEvent.press(view.getByText('Turn phone light on'));
  expect(view.getByTestId('check-camera').props.enableTorch).toBe(true);
  fireEvent.press(view.getByText('Capture first view'));
  fireEvent.press(view.getByText('Hold still…'));
  const guide = await view.findByLabelText(
    'First view alignment guide',
    {},
    { timeout: 3000 }
  );
  expect(guide.props.source.uri).toBe('test-10');
  expect(view.getByTestId('check-camera').props.enableTorch).toBe(false);
  expect(mockSnap).toHaveBeenCalledTimes(3);
  expect(removeTemporary).toHaveBeenCalledTimes(2);
  view.unmount();
  expect(removeTemporary).toHaveBeenCalledWith('test-10');
});
it('keeps a valid first frame when a device refuses the next capture', async () => {
  mockSnap
    .mockResolvedValueOnce(picture(31))
    .mockRejectedValueOnce(new Error());
  const view = render(<TwoLightCheck close={jest.fn()} />);
  fireEvent(view.getByTestId('check-camera'), 'cameraReady');
  fireEvent.press(view.getByText('Capture first view'));
  await view.findByText('Change the lighting');
  expect(removeTemporary).not.toHaveBeenCalled();
  view.unmount();
  expect(removeTemporary).toHaveBeenCalledWith('test-31');
});
