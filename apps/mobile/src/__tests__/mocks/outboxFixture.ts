// Active SQLCipher outbox with isolated native storage and transport fakes.
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { LocalDatabase } from '../../services/LocalDatabase';
import { MessagingService } from '../../services/MessagingService';
import { JobService } from '../../services/JobService';
import { OfflineManagerClass } from '../../services/OfflineManager';
import { setOutboxAccount } from '../../services/offline/outboxSession';

jest.mock('../../services/LocalDatabase', () => ({
  LocalDatabase: {
    init: jest.fn(),
    readOutbox: jest.fn(),
    putOutbox: jest.fn(),
    removeOutbox: jest.fn(),
    purgeOutbox: jest.fn(),
  },
}));
jest.mock('../../services/MessagingService', () => ({
  MessagingService: { sendMessage: jest.fn() },
}));
jest.mock('../../services/JobService', () => ({
  JobService: { createJob: jest.fn() },
}));
jest.mock('../../services/UserService', () => ({
  UserService: { updateUserProfile: jest.fn() },
}));
jest.mock('../../lib/queryClient', () => ({
  queryClient: { invalidateQueries: jest.fn() },
}));
jest.mock('@react-native-community/netinfo', () => ({ fetch: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  multiRemove: jest.fn(),
}));
jest.mock('expo-crypto', () => {
  let id = 0;
  return { randomUUID: () => 'uuid-' + ++id };
});

export const message = {
  entity: 'message',
  type: 'CREATE' as const,
  maxRetries: 3,
  data: { jobId: 'j', receiverId: 'r', senderId: 'a', messageText: 'hello' },
  queryKey: ['messages', 'j'],
};
export function setup() {
  jest.resetAllMocks();
  const rows = new Map<string, string>();
  const db = jest.mocked(LocalDatabase);
  db.init.mockResolvedValue();
  db.putOutbox.mockImplementation(async (owner, id, payload, once) => {
    const key = owner + ':' + id;
    if (!once || !rows.has(key)) rows.set(key, payload);
  });
  db.readOutbox.mockImplementation(async (owner) =>
    Array.from(rows)
      .filter(([key]) => key.startsWith(owner + ':'))
      .map(([, value]) => value)
  );
  db.removeOutbox.mockImplementation(async (owner, id) => {
    rows.delete(owner + ':' + id);
  });
  db.purgeOutbox.mockImplementation(async (keep) => {
    for (const key of rows.keys())
      if (!keep || !key.startsWith(keep + ':')) rows.delete(key);
  });
  const net = NetInfo.fetch as jest.Mock;
  net.mockResolvedValue({ isConnected: true, isInternetReachable: true });
  const storage = jest.mocked(AsyncStorage);
  storage.getItem.mockResolvedValue(null);
  storage.multiRemove.mockResolvedValue();
  const lease = setOutboxAccount('a', true)!;
  const send = MessagingService.sendMessage as jest.Mock;
  send.mockResolvedValue({ id: 'confirmed' });
  const createJob = JobService.createJob as jest.Mock;
  createJob.mockResolvedValue({ id: 'created' });
  return {
    manager: new OfflineManagerClass(),
    db,
    net,
    storage,
    rows,
    send,
    createJob,
    lease,
  };
}
export { OfflineManagerClass, setOutboxAccount };
