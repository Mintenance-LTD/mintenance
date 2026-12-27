import React from 'react';
import { AppState, Text } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { HomeJourneyCard } from '../components/HomeJourneyCard';

const mockGet = jest.fn();
const mockAvailable = jest.fn(() => true);
jest.mock('../../../utils/mobileApiClient', () => ({
  mobileApiClient: { get: (...args: unknown[]) => mockGet(...args) },
}));
jest.mock('../../../components/map/StagingStreetMap', () => ({
  stagingStreets: false,
}));
jest.mock('../../../utils/mapAvailability', () => ({
  shouldRenderNativeMap: () => mockAvailable(),
}));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]),
}));
jest.mock('react-native-maps', () => ({
  __esModule: true,
  default: 'MapView',
  Marker: 'Marker',
}));

const open = jest.fn();
function card() {
  return render(
    <HomeJourneyCard greeting='Good afternoon' compact={false} onOpen={open}>
      <Text>Home, taken care of.</Text>
    </HomeJourneyCard>
  );
}
function active() {
  return {
    journey: {
      jobId: 'job',
      title: 'Garden',
      position: {
        contractor: { latitude: 51.5, longitude: -0.07 },
        destination: { latitude: 51.53, longitude: -0.05 },
        etaMinutes: 3,
        expiresAt: Date.now() + 5000,
      },
    },
  };
}

describe('home travel preview', () => {
  let change: (state: string) => void;
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockAvailable.mockReturnValue(true);
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_event, listener) => {
        change = listener as (state: string) => void;
        return { remove: jest.fn() };
      });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });
  it('switches from the greeting to live travel and opens details for this job', async () => {
    mockGet.mockReset().mockResolvedValueOnce({ journey: null });
    const screen = card();
    await act(async () => {});
    expect(screen.getByText('Home, taken care of.')).toBeTruthy();
    mockGet.mockImplementationOnce(() => Promise.resolve(active()));
    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    expect(mockGet).toHaveBeenCalledWith(
      '/api/jobs/travel',
      expect.objectContaining({ cache: 'no-store' })
    );
    expect(screen.getByText('Contractor on the way')).toBeTruthy();
    fireEvent.press(screen.getByLabelText(/Contractor on the way.*View job/));
    expect(open).toHaveBeenCalledWith('job');
  });
  it('expires the pin and ETA without waiting for a response, then hides on arrival', async () => {
    mockGet
      .mockReset()
      .mockResolvedValueOnce(active())
      .mockResolvedValueOnce({ journey: null });
    const screen = card();
    await act(async () => {});
    expect(
      screen.getByTestId('journey-map', { includeHiddenElements: true })
    ).toBeTruthy();
    expect(screen.getByText(/About 3 minutes/)).toBeTruthy();
    act(() => {
      jest.advanceTimersByTime(5001);
    });
    expect(
      screen.queryByTestId('journey-map', { includeHiddenElements: true })
    ).toBeNull();
    expect(screen.queryByText(/About 3 minutes/)).toBeNull();
    expect(screen.getByText('Contractor on the way')).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });
    expect(screen.getByText('Home, taken care of.')).toBeTruthy();
  });
  it('aborts on background, stops polling and removes the location', async () => {
    mockGet.mockReset().mockResolvedValueOnce(active());
    const screen = card();
    await act(async () => {});
    expect(
      screen.getByTestId('journey-map', { includeHiddenElements: true })
    ).toBeTruthy();
    act(() => {
      change('background');
      jest.advanceTimersByTime(60_000);
    });
    expect(mockGet.mock.calls[0][1].signal.aborted).toBe(true);
    expect(
      screen.queryByTestId('journey-map', { includeHiddenElements: true })
    ).toBeNull();
    expect(mockGet).toHaveBeenCalledTimes(1);
  });
  it('keeps ETA without a native map and clears on failure', async () => {
    mockAvailable.mockReturnValue(false);
    mockGet
      .mockReset()
      .mockResolvedValueOnce(active())
      .mockRejectedValueOnce(new Error('offline'));
    const screen = card();
    await act(async () => {});
    expect(screen.getByText(/About 3 minutes/)).toBeTruthy();
    expect(
      screen.queryByTestId('journey-map', { includeHiddenElements: true })
    ).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(15_000);
    });
    expect(screen.getByText('Home, taken care of.')).toBeTruthy();
  });
});
