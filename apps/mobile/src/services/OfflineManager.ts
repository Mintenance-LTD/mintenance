import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import { queryClient } from '../lib/queryClient';
import { logger } from '../utils/logger';
import { ActionExecutor } from './offline/ActionExecutor';
import {
  checkLease,
  currentLease,
  setOutboxAccount,
  type OutboxLease,
} from './offline/outboxSession';
import type { OfflineAction, SyncStatus } from './offline/types';
import { LocalDatabase } from './LocalDatabase';

export type {
  ConflictResolutionStrategy,
  DataConflict,
  OfflineAction,
  SyncStatus,
} from './offline/types';

type NewAction = Omit<OfflineAction, 'id' | 'timestamp' | 'retryCount'>;
type Listener = (status: SyncStatus, count: number) => void;
const obsoleteKeys = [
  'OFFLINE_QUEUE',
  'ENTITY_VERSIONS',
  'CONFLICT_QUEUE',
  'saved_jobs',
];

// Only explicit creates with an independently verifiable actor are eligible.
// Uncertain writes (including old versions' partially attempted actions) must
// be reviewed before another attempt. Never trust the current login as author.
function owned(action: NewAction, owner: string): boolean {
  const data = action?.data as Record<string, unknown> | undefined;
  if (!data || typeof data !== 'object') return false;
  if (action.type === 'CREATE' && action.entity === 'message')
    return data.senderId === owner && !!data.receiverId && !!data.jobId;
  if (action.type === 'CREATE' && action.entity === 'job')
    return (
      (data.homeowner_id ?? data.homeownerId) === owner &&
      (!data.homeownerId || data.homeownerId === owner)
    );
  return (
    action.type === 'UPDATE' &&
    action.entity === 'profile' &&
    data.userId === owner
  );
}

function withSubmissionId(action: OfflineAction) {
  if (action.entity === 'job' && action.type === 'CREATE') {
    const job = action.data as Record<string, unknown>;
    return {
      ...action,
      data: { ...job, submissionId: job.submissionId ?? randomUUID() },
    };
  }
  return action;
}

export class OfflineManagerClass {
  private readonly listeners = new Set<Listener>();
  private readonly executor = new ActionExecutor();
  private worker: { lease: OutboxLease; done: Promise<void> } | null = null;
  private writes: Promise<void> = Promise.resolve();

  // Serialize only local writes. Network latency must never delay logout.
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const result = this.writes.then(work);
    this.writes = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  private async open(lease: OutboxLease) {
    checkLease(lease);
    if (Platform.OS === 'web')
      throw new Error(
        'Encrypted offline storage is unavailable on this device.'
      );
    await LocalDatabase.init();
    checkLease(lease);
  }

  async activate(lease: OutboxLease): Promise<void> {
    await this.serial(async () => {
      await this.open(lease);
      await LocalDatabase.purgeOutbox(lease.owner);
      checkLease(lease);
      const raw = await AsyncStorage.getItem('OFFLINE_QUEUE');
      checkLease(lease);
      if (raw) {
        let records: OfflineAction[] = [];
        try {
          const legacy = JSON.parse(raw);
          if (Array.isArray(legacy)) records = legacy;
        } catch {
          logger.warn('Discarding unreadable legacy offline data');
        }
        for (const row of records) {
          if (!row || !row.id || typeof row.id !== 'string') continue;
          if (typeof row.data === 'string') {
            try {
              row.data = JSON.parse(row.data);
            } catch {
              continue;
            }
          }
          if (!owned(row, lease.owner)) continue;
          const item = { ...row, review: true };
          checkLease(lease);
          await LocalDatabase.putOutbox(
            lease.owner,
            item.id,
            JSON.stringify(withSubmissionId(item)),
            true
          );
        }
      }
      checkLease(lease);
      await AsyncStorage.multiRemove(obsoleteKeys);
    });
    await this.publish(lease);
    checkLease(lease);
    await this.syncQueue();
  }

  async queueAction(action: NewAction): Promise<string> {
    const lease = currentLease();
    checkLease(lease);
    if (!owned(action, lease.owner))
      throw new Error('The pending change has no matching owner.');
    const id = action.sourceId ?? randomUUID();
    // Only a message known never to have left this phone can be sent
    // automatically. Recovery of any other operation requires confirmation.
    const item: OfflineAction = {
      ...action,
      id,
      timestamp: Date.now(),
      retryCount: 0,
      review:
        !!action.review || !!action.sourceId || action.entity !== 'message',
    };
    const payload = JSON.stringify(withSubmissionId(item));
    await this.serial(async () => {
      await this.open(lease);
      await LocalDatabase.putOutbox(lease.owner, id, payload, true);
    });
    checkLease(lease);
    await this.publish(lease);
    return id;
  }

  private async read(lease: OutboxLease): Promise<OfflineAction[]> {
    await this.open(lease);
    const rows = await LocalDatabase.readOutbox(lease.owner);
    checkLease(lease);
    return rows.map((raw) => {
      const item = JSON.parse(raw) as OfflineAction;
      if (!owned(item, lease.owner))
        throw new Error('Pending changes require review.');
      return item;
    });
  }

  async getQueue(): Promise<OfflineAction[]> {
    const lease = currentLease();
    if (!lease) return [];
    return this.read(lease);
  }

  async clearQueue(): Promise<void> {
    // Revoke before clearing even if sign-out came from a session event.
    setOutboxAccount(null);
    await this.serial(async () => {
      try {
        await AsyncStorage.multiRemove(obsoleteKeys);
      } finally {
        if (Platform.OS !== 'web') {
          await LocalDatabase.init();
          await LocalDatabase.purgeOutbox();
        }
      }
    });
    this.notify('synced', 0);
  }

  async discard(id: string): Promise<void> {
    const lease = currentLease();
    checkLease(lease);
    await this.serial(async () => {
      await this.open(lease);
      const item = (await this.read(lease)).find((row) => row.id === id);
      checkLease(lease);
      await LocalDatabase.removeOutbox(lease.owner, id);
      if (item?.queryKey)
        void queryClient.invalidateQueries({ queryKey: item.queryKey });
    });
    await this.publish(lease);
  }

  private async publish(lease: OutboxLease): Promise<void> {
    const queue = await this.read(lease);
    checkLease(lease);
    this.notify(
      queue.some((item) => item.review)
        ? 'error'
        : queue.length
          ? 'pending'
          : 'synced',
      queue.length
    );
  }

  async syncQueue(retryId?: string): Promise<void> {
    const lease = currentLease();
    if (!lease) return;
    if (this.worker?.lease === lease) return this.worker.done;
    const done = this.drain(lease, retryId)
      .catch(() => {
        if (currentLease() !== lease) return;
        this.notify('error', 0);
        logger.warn('Cannot open pending changes. Reconnect and try again.');
      })
      .finally(() => {
        if (this.worker?.lease === lease) this.worker = null;
      });
    this.worker = { lease, done };
    return done;
  }

  private async drain(lease: OutboxLease, retryId?: string) {
    const net = await NetInfo.fetch();
    checkLease(lease);
    if (!net.isConnected || !net.isInternetReachable) return;
    const queue = await this.read(lease);
    for (const item of queue) {
      if (retryId ? item.id !== retryId : item.review) continue;
      checkLease(lease);
      this.notify('syncing', queue.length);
      // Write ahead of the request. A crash or lost response leaves an
      // actionable item; reopening the app cannot silently send it twice.
      const claimed = await this.serial(async () => {
        const latest = await this.read(lease);
        const row = latest.find((entry) => entry.id === item.id);
        if (!row || (row.review && !retryId)) return false;
        checkLease(lease);
        await LocalDatabase.putOutbox(
          lease.owner,
          item.id,
          JSON.stringify({
            ...item,
            review: true,
            retryCount: item.retryCount + 1,
          })
        );
        return true;
      });
      if (!claimed) continue;
      checkLease(lease);
      if (!owned(item, lease.owner)) throw new Error('Account changed');
      try {
        await this.executor.executeAction(item);
      } catch {
        // Neither a refusal nor a timeout proves that re-sending is safe.
        continue;
      }
      checkLease(lease);
      await this.serial(async () => {
        checkLease(lease);
        await LocalDatabase.removeOutbox(lease.owner, item.id);
      });
      checkLease(lease);
      if (item.queryKey)
        await queryClient.invalidateQueries({ queryKey: item.queryKey });
    }
    await this.publish(lease);
  }

  onSyncStatusChange(listener: Listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(status: SyncStatus, count: number) {
    for (const listener of this.listeners) {
      try {
        listener(status, count);
      } catch {
        logger.warn('Sync listener failed');
      }
    }
  }

  async getPendingActionsCount(): Promise<number> {
    return (await this.getQueue()).length;
  }

  async hasPendingActions(): Promise<boolean> {
    return (await this.getPendingActionsCount()) > 0;
  }
}

export const OfflineManager = new OfflineManagerClass();
