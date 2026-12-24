import { setup, message, OfflineManagerClass } from '../mocks/outboxFixture';

describe('Encrypted outbox delivery', () => {
  it.each(['text', 'image', 'file'])(
    'preserves %s and attachment metadata across a restart',
    async (messageType) => {
      const { manager, send, storage } = setup();
      const attachment =
        messageType === 'text' ? undefined : 'https://example.org/item';
      const messageText = attachment ? '' : 'hello';
      const id = await manager.queueAction({
        ...message,
        data: {
          ...message.data,
          messageType,
          messageText,
          attachmentUrl: attachment,
        },
      });
      expect(storage.setItem).not.toHaveBeenCalled();
      expect(await manager.hasPendingActions()).toBe(true);
      expect(await manager.getQueue()).toMatchObject([{ id, review: false }]);
      const reopened = new OfflineManagerClass();
      await reopened.syncQueue();
      expect(send).toHaveBeenCalledWith(
        'j',
        'r',
        messageText,
        'a',
        messageType,
        attachment
      );
      expect(await reopened.getPendingActionsCount()).toBe(0);
    }
  );

  it('migrates attributable legacy fields once and waits for review', async () => {
    const { manager, lease, send, storage } = setup();
    storage.getItem.mockResolvedValue(
      JSON.stringify([
        {
          ...message,
          id: 'old',
          data: JSON.stringify({
            senderId: 'a',
            receiverId: 'r',
            jobId: 'j',
            message: 'old text',
          }),
        },
        { ...message, id: 'other', data: { ...message.data, senderId: 'b' } },
        {
          id: 'anonymous',
          type: 'CREATE',
          entity: 'job',
          data: { title: 'private' },
        },
        { id: 'corrupt', data: '{' },
      ])
    );
    await manager.activate(lease);
    await manager.activate(lease);
    expect(storage.multiRemove).toHaveBeenCalledWith(
      expect.arrayContaining(['OFFLINE_QUEUE'])
    );
    expect(await manager.getQueue()).toMatchObject([
      { id: 'old', review: true },
    ]);
    expect(send).not.toHaveBeenCalled();
    await manager.syncQueue('old');
    expect(send).toHaveBeenCalledWith(
      'j',
      'r',
      'old text',
      'a',
      'text',
      undefined
    );
    expect(await manager.getQueue()).toEqual([]);
  });

  it('does not erase legacy storage before the encrypted insert succeeds', async () => {
    const { manager, lease, db, storage } = setup();
    storage.getItem.mockResolvedValue(
      JSON.stringify([{ ...message, id: 'old' }])
    );
    db.putOutbox.mockRejectedValueOnce(new Error('locked'));
    await expect(manager.activate(lease)).rejects.toThrow('locked');
    expect(storage.multiRemove).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('removes only the selected pending item and emits accurate counts', async () => {
    const { manager } = setup();
    const listener = jest.fn();
    const stop = manager.onSyncStatusChange(listener);
    const id = await manager.queueAction({ ...message, review: true });
    const other = await manager.queueAction({ ...message, review: true });
    expect(listener).toHaveBeenLastCalledWith('error', 2);
    await manager.discard(id);
    expect(await manager.getQueue()).toMatchObject([{ id: other }]);
    expect(listener).toHaveBeenLastCalledWith('error', 1);
    stop();
    await manager.discard(other);
    expect(listener).toHaveBeenLastCalledWith('error', 1);
  });
});
