import { setup, message, OfflineManagerClass } from '../mocks/outboxFixture';

describe('Uncertain responses and retries', () => {
  it.each([403, 429, 500, 'timeout'])(
    'keeps %s actionable through a restart without blind retries',
    async (status) => {
      const { manager, send } = setup();
      send.mockRejectedValueOnce({ status });
      const id = await manager.queueAction(message);
      await Promise.all([manager.syncQueue(), manager.syncQueue()]);
      const next = new OfflineManagerClass();
      await next.syncQueue();
      expect(send).toHaveBeenCalledTimes(1);
      expect(await next.getQueue()).toMatchObject([
        { id, review: true, retryCount: 1 },
      ]);
      await next.syncQueue(id);
      expect(send).toHaveBeenCalledTimes(2);
      expect(await next.getQueue()).toEqual([]);
    }
  );
  it.each([null, {}, { id: 'temp_message_1' }])(
    'never treats %p as confirmed',
    async (result) => {
      const { manager, send } = setup();
      send.mockResolvedValueOnce(result);
      await manager.queueAction(message);
      await manager.syncQueue();
      expect(await manager.getQueue()).toMatchObject([{ review: true }]);
    }
  );
  it('writes the uncertain state before dispatch and stops on storage failure', async () => {
    const { manager, send, db } = setup();
    await manager.queueAction(message);
    db.putOutbox.mockRejectedValueOnce(new Error('disk full'));
    await manager.syncQueue();
    expect(send).not.toHaveBeenCalled();
    expect(await manager.getQueue()).toMatchObject([{ review: false }]);
  });
  it.each([false, null])(
    'does not send with reachability %p',
    async (isInternetReachable) => {
      const { manager, send, net } = setup();
      net.mockResolvedValue({ isConnected: true, isInternetReachable });
      await manager.queueAction(message);
      await manager.syncQueue();
      expect(send).not.toHaveBeenCalled();
    }
  );
  it('does not automatically replay online sends with unknown acceptance', async () => {
    const { manager, send } = setup();
    await manager.queueAction({ ...message, review: true });
    await manager.syncQueue();
    expect(send).not.toHaveBeenCalled();
  });
  it('reuses the submission ID across manual retry of an owned legacy job', async () => {
    const { manager, createJob } = setup();
    const id = await manager.queueAction({
      ...message,
      entity: 'job',
      data: { homeownerId: 'a', title: 'job' },
    });
    createJob.mockRejectedValueOnce({ status: 403 });
    await manager.syncQueue();
    expect(createJob).not.toHaveBeenCalled();
    await manager.syncQueue(id);
    expect(await manager.getQueue()).toMatchObject([{ review: true }]);
    await new OfflineManagerClass().syncQueue(id);
    expect(createJob.mock.calls[0][0].submissionId).toBeTruthy();
    expect(createJob.mock.calls[1][0]).toEqual(createJob.mock.calls[0][0]);
    expect(await manager.getQueue()).toEqual([]);
  });
});
