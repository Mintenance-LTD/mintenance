import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  BackgroundLocationTask,
  BACKGROUND_LOCATION_TASK,
} from '../BackgroundLocationTask';

jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));
jest.mock('expo-location', () => ({
  hasStartedLocationUpdatesAsync: jest.fn(),
  stopLocationUpdatesAsync: jest.fn(),
  requestBackgroundPermissionsAsync: jest.fn(),
  startLocationUpdatesAsync: jest.fn(),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  removeItem: jest.fn().mockResolvedValue(undefined),
  getItem: jest.fn(),
}));

const [name, executor] = (TaskManager.defineTask as jest.Mock).mock.calls[0];
beforeEach(() => {
  jest.clearAllMocks();
});
it('retires a legacy scheduled task without processing coordinates or requesting permission', async () => {
  expect(name).toEqual(BACKGROUND_LOCATION_TASK);
  jest
    .mocked(Location.hasStartedLocationUpdatesAsync)
    .mockResolvedValueOnce(true);
  await executor({
    data: { locations: [{ coords: { latitude: 1, longitude: 1 } }] },
  });
  expect(Location.stopLocationUpdatesAsync).toHaveBeenCalledWith(name);
  expect(Location.startLocationUpdatesAsync).not.toHaveBeenCalled();
  expect(Location.requestBackgroundPermissionsAsync).not.toHaveBeenCalled();
  expect(AsyncStorage.getItem).not.toHaveBeenCalled();
  expect(AsyncStorage.removeItem).toHaveBeenCalledWith(
    'background-location-context-v1'
  );
});
it('removes old context even when the native task is unavailable', async () => {
  jest
    .mocked(Location.hasStartedLocationUpdatesAsync)
    .mockRejectedValueOnce(new Error('unavailable'));
  await BackgroundLocationTask.stop();
  expect(AsyncStorage.removeItem).toHaveBeenCalledWith(
    'background-location-context-v1'
  );
});
