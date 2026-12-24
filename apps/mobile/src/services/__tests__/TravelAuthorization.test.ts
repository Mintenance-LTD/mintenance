import { requireActiveTravel, MAX_TRIP_MS } from '../TravelAuthorization';
import { mobileApiClient } from '../../utils/mobileApiClient';

jest.mock('../../utils/mobileApiClient', () => ({
  mobileApiClient: { get: jest.fn() },
}));
jest.mock('expo-location', () => ({
  getForegroundPermissionsAsync: async () => ({ status: 'granted' }),
}));
const trip = {
  job_id: 'j',
  contractor_id: 'c',
  job: { id: 'j', contractor_id: 'c', status: 'assigned' },
  status: 'en_route',
  started_at: new Date().toISOString(),
};
it.each([
  { status: 'cancelled' },
  { job_id: 'other' },
  { contractor_id: 'other' },
  { job: undefined },
  { job: { ...trip.job, status: 'completed' } },
  { job: { ...trip.job, contractor_id: 'other' } },
  { started_at: 'invalid' },
  { started_at: new Date(Date.now() - MAX_TRIP_MS).toISOString() },
])('rejects a trip with %j', async (change) => {
  (mobileApiClient.get as jest.Mock).mockResolvedValueOnce({
    trips: [{ ...trip, ...change }],
  });
  await expect(
    requireActiveTravel('c', 'j', null, new AbortController().signal)
  ).rejects.toThrow(/no longer/);
});
it('rejects a cancelled appointment', async () => {
  (mobileApiClient.get as jest.Mock).mockResolvedValueOnce({
    appointment: {
      id: 'm',
      job_id: 'j',
      contractor_id: 'c',
      status: 'cancelled',
    },
  });
  await expect(
    requireActiveTravel('c', 'j', 'm', new AbortController().signal)
  ).rejects.toThrow(/no longer/);
});
