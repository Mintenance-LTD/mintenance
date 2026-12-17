import { renderHook } from '@testing-library/react-native';
import * as ScreenCapture from 'expo-screen-capture';
import { useScreenCaptureGuard } from '../useScreenCaptureGuard';

jest.mock('expo-screen-capture', () => ({
  preventScreenCaptureAsync: jest.fn().mockResolvedValue(undefined),
  allowScreenCaptureAsync: jest.fn().mockResolvedValue(undefined),
}));

beforeEach(() => jest.clearAllMocks());

it('keeps login protected when registration closes above it', () => {
  const login = renderHook(() => useScreenCaptureGuard());
  const registration = renderHook(() => useScreenCaptureGuard());
  expect(ScreenCapture.preventScreenCaptureAsync).toHaveBeenCalledTimes(1);
  registration.unmount();
  expect(ScreenCapture.allowScreenCaptureAsync).not.toHaveBeenCalled();
  login.unmount();
  expect(ScreenCapture.allowScreenCaptureAsync).toHaveBeenCalledTimes(1);
  expect(ScreenCapture.allowScreenCaptureAsync).toHaveBeenCalledWith(
    jest.mocked(ScreenCapture.preventScreenCaptureAsync).mock.calls[0][0]
  );
});

it('releases only the last enabled guard, regardless of mount order', () => {
  const first = renderHook(
    (enabled: boolean) => useScreenCaptureGuard(enabled),
    {
      initialProps: false,
    }
  );
  expect(ScreenCapture.preventScreenCaptureAsync).not.toHaveBeenCalled();
  first.rerender(true);
  const next = renderHook(() => useScreenCaptureGuard());
  first.rerender(false);
  first.unmount();
  expect(ScreenCapture.allowScreenCaptureAsync).not.toHaveBeenCalled();
  next.unmount();
  expect(ScreenCapture.allowScreenCaptureAsync).toHaveBeenCalledTimes(1);
});
