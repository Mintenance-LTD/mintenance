import * as Notifications from 'expo-notifications';
import {
  handleNotificationResponse,
  processLastNotificationResponse,
} from '../NotificationDeepLink';

jest.mock('expo-notifications', () => ({
  getLastNotificationResponseAsync: jest.fn(),
  getLastNotificationResponse: jest.fn(),
  clearLastNotificationResponse: jest.fn(),
}));
jest.mock('../../../utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() },
}));
jest.mock('../../../config/sentry', () => ({ addBreadcrumb: jest.fn() }));

const nav = { navigate: jest.fn(), reset: jest.fn(), isReady: () => true };
const enqueue = jest.fn();
const read = jest.fn(async () => {});
const makeResponse = (
  identifier: string | null,
  data: Record<string, unknown> = {}
) =>
  ({
    notification: {
      date: identifier ? 123 : 0,
      request: { identifier, trigger: { type: 'push' }, content: { data } },
    },
    actionIdentifier: 'default',
  }) as unknown as Notifications.NotificationResponse;

beforeEach(() => jest.clearAllMocks());

it.each([null, '', '  '])(
  'ignores Android launch extras with identifier %p before any side effects',
  async (id) => {
    const launch = makeResponse(id, { notificationId: 'irrelevant' });
    jest
      .mocked(Notifications.getLastNotificationResponseAsync)
      .mockResolvedValueOnce(launch);
    await processLastNotificationResponse(nav, enqueue, read);
    await handleNotificationResponse(launch, nav, enqueue, read);
    await handleNotificationResponse(launch, null, enqueue, read);
    expect(nav.navigate).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
    expect(Notifications.clearLastNotificationResponse).not.toHaveBeenCalled();
  }
);

it('routes a real notification with no type to the inbox and consumes the tap', async () => {
  const response = makeResponse('push-1', { notificationId: 'n1' });
  jest
    .mocked(Notifications.getLastNotificationResponseAsync)
    .mockResolvedValueOnce(response);
  jest
    .mocked(Notifications.getLastNotificationResponse)
    .mockReturnValueOnce(response);
  await processLastNotificationResponse(nav, enqueue, read);
  expect(nav.navigate).toHaveBeenCalledWith('Modal', {
    screen: 'Notifications',
  });
  expect(read).toHaveBeenCalledTimes(1);
  expect(Notifications.clearLastNotificationResponse).toHaveBeenCalledTimes(1);
});

it('queues a real tap when navigation is absent and preserves a newer one', async () => {
  const response = makeResponse('push-2', {
    type: 'job_assigned',
    jobId: 'job-2',
  });
  await handleNotificationResponse(response, null, enqueue, read);
  expect(enqueue).toHaveBeenCalledWith(response.notification);
  jest
    .mocked(Notifications.getLastNotificationResponse)
    .mockReturnValueOnce(makeResponse('push-3'));
  await handleNotificationResponse(response, nav, enqueue, read);
  expect(nav.navigate).toHaveBeenCalledWith(
    'Main',
    expect.objectContaining({ screen: 'JobsTab' })
  );
  expect(Notifications.clearLastNotificationResponse).not.toHaveBeenCalled();
});
