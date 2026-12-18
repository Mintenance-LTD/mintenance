import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { formatUKSchedule } from '@/lib/scheduling/uk-date-time';
import { NotificationsInboxView } from '@/components/notifications/NotificationsInboxView';

afterEach(cleanup);

it('distinguishes repeated UK visit times when the clocks go back', () => {
  expect(formatUKSchedule('2026-10-25T00:30:00Z')).toMatch(/01:30 BST$/);
  expect(formatUKSchedule('2026-10-25T01:30:00Z')).toMatch(/01:30 GMT$/);
});

it('keeps keyboard deletion separate from opening a notification', async () => {
  const open = vi.fn();
  const remove = vi.fn();
  const user = userEvent.setup();
  render(
    <NotificationsInboxView
      notifications={[
        {
          id: 'one',
          type: 'job',
          title: 'Visit confirmed',
          message: 'Visit tomorrow',
          created_at: new Date().toISOString(),
          is_read: false,
        },
      ]}
      filter='all'
      loading={false}
      onFilterChange={vi.fn()}
      onMarkAllRead={vi.fn()}
      onNotificationClick={open}
      onDelete={remove}
      preferencesHref='/settings/notifications'
    />
  );
  const deletion = screen.getByRole('button', { name: 'Delete notification' });
  expect(deletion.parentElement?.closest('button,[role=button]')).toBeNull();
  deletion.focus();
  await user.keyboard('{Enter}');
  expect(remove).toHaveBeenCalledWith('one');
  expect(open).not.toHaveBeenCalled();
  screen.getByRole('button', { name: /Visit confirmed/ }).focus();
  await user.keyboard(' ');
  expect(open).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledTimes(1);
});
