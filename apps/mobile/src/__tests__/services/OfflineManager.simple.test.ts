import {
  setup,
  message,
  setOutboxAccount,
  OfflineManagerClass,
} from '../mocks/outboxFixture';

describe('Outbox account boundaries', () => {
  it.each(['b', null, undefined, ''])(
    'rejects an unattributable message from %s',
    async (senderId) => {
      const { manager, db } = setup();
      await expect(
        manager.queueAction({ ...message, data: { ...message.data, senderId } })
      ).rejects.toThrow(/owner/);
      expect(db.putOutbox).not.toHaveBeenCalled();
    }
  );
  it('purges a prior account without ever showing or sending their messages', async () => {
    const { manager, rows, send } = setup();
    await manager.queueAction(message);
    const lease = setOutboxAccount('b')!;
    const next = new OfflineManagerClass();
    expect(await next.getQueue()).toEqual([]);
    await next.activate(lease);
    expect(rows.size).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
  it('revokes an in-flight request before clearing and never requeues a late failure', async () => {
    const { manager, lease, send, rows, storage } = setup();
    let fail!: (err: Error) => void;
    const started = new Promise<void>((resolve) =>
      send.mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            fail = reject;
            resolve();
          })
      )
    );
    await manager.queueAction(message);
    await manager.queueAction(message);
    const worker = manager.syncQueue();
    await started;
    setOutboxAccount(null);
    expect(lease.signal.aborted).toBe(true);
    await manager.clearQueue();
    setOutboxAccount('b');
    fail(new Error('timeout'));
    await worker;
    expect(rows.size).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect(storage.setItem).not.toHaveBeenCalled();
  });
  it('stops a stale worker even after a second login with the same account', async () => {
    const { manager, net, send } = setup();
    await manager.queueAction(message);
    let resume!: (value: unknown) => void;
    net.mockImplementation(
      () =>
        new Promise((resolve) => {
          resume = resolve;
        })
    );
    const worker = manager.syncQueue();
    setOutboxAccount(null);
    setOutboxAccount('a');
    resume({ isConnected: true, isInternetReachable: true });
    await worker;
    expect(send).not.toHaveBeenCalled();
  });
  it('still erases encrypted payloads if legacy key deletion fails', async () => {
    const { manager, storage, rows } = setup();
    await manager.queueAction(message);
    storage.multiRemove.mockRejectedValueOnce(new Error('legacy error'));
    await expect(manager.clearQueue()).rejects.toThrow('legacy error');
    expect(rows.size).toBe(0);
  });
});
