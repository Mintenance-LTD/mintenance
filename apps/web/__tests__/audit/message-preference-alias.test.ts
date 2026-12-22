import { GET, PATCH } from '@/app/api/user/notification-preferences/route';
import { isTypeDisabled } from '@/lib/services/notifications/NotificationPreferenceResolver';

const db = vi.hoisted(() => ({ from: vi.fn(), upsert: vi.fn() }));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_options: unknown, handler: unknown) => handler,
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from: db.from },
}));

const url = 'http://localhost/api/user/notification-preferences';
const context = { user: { id: 'account' } };
const patch = (body: object) =>
  PATCH(
    new Request(url, { method: 'PATCH', body: JSON.stringify(body) }) as never,
    context as never
  );

beforeEach(() => {
  vi.clearAllMocks();
  const row = {
    user_id: context.user.id,
    disabled_types: ['message', 'future_type'],
  };
  const result = () => Promise.resolve({ data: row, error: null });
  db.from.mockReturnValue({
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: result,
    upsert: db.upsert,
  });
  db.upsert.mockImplementation((updates) => {
    Object.assign(row, updates);
    return { select: () => ({ single: result }) };
  });
});

it('exposes a legacy mute on the current message switch and allows re-enabling it', async () => {
  const initial = await GET(new Request(url) as never, context as never);
  const prefs = await initial.json();
  expect(prefs.disabled_types).toEqual(['message_received', 'future_type']);
  expect(isTypeDisabled(prefs, 'message')).toBe(true);
  const saved = await patch({
    disabled_types: prefs.disabled_types.filter(
      (t: string) => t !== 'message_received'
    ),
  });
  const enabled = await saved.json();
  expect(enabled.disabled_types).toEqual(['future_type']);
  expect(isTypeDisabled(enabled, 'message')).toBe(false);
  expect(isTypeDisabled(enabled, 'message_received')).toBe(false);
});

it('stores one mute when an older client sends both names', async () => {
  await patch({
    disabled_types: ['message', 'message_received', 'bid_received'],
  });
  expect(db.upsert.mock.calls[0][0].disabled_types).toEqual([
    'message_received',
    'bid_received',
  ]);
});

it('preserves existing mutes on a partial channel update', async () => {
  const response = await patch({ push_enabled: false });
  expect(db.upsert.mock.calls[0][0]).not.toHaveProperty('disabled_types');
  expect((await response.json()).disabled_types).toEqual([
    'message_received',
    'future_type',
  ]);
});
