// Old builds may still have a registered task and a persisted destination.
// Keep the handler under its old name solely to retire those registrations.
// Ignore any delivered coordinates, even if native cleanup fails.
import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logger } from '../utils/logger';

export const BACKGROUND_LOCATION_TASK =
  'mintenance-contractor-background-location';
export const BackgroundLocationTask = {
  async stop(): Promise<void> {
    try {
      if (
        await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK)
      )
        await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    } catch {
      logger.warn('Could not unregister previous location task');
    } finally {
      try {
        await AsyncStorage.removeItem('background-location-context-v1');
      } catch {
        logger.warn('Could not delete previous trip context');
      }
    }
  },
};
TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async () =>
  BackgroundLocationTask.stop()
);
export default BackgroundLocationTask;
