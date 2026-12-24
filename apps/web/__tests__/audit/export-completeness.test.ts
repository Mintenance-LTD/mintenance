import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  update: vi.fn(),
  failedTable: '',
  failCompletion: false,
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, handler: unknown) => handler,
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from: mocks.from, rpc: mocks.rpc },
}));
vi.mock('@/lib/validation/validator', () => ({
  validateRequest: async () => ({
    data: { email: 'synthetic@example.invalid' },
  }),
}));
import { POST } from '@/app/api/gdpr/export-data/route';
const call = () =>
  (
    POST as unknown as (
      request: NextRequest,
      context: unknown
    ) => Promise<Response>
  )(
    new NextRequest('http://localhost/api/gdpr/export-data', {
      method: 'POST',
      body: '{}',
    }),
    { user: { id: 'synthetic-user', email: 'synthetic@example.invalid' } }
  );
beforeEach(() => {
  vi.clearAllMocks();
  mocks.failedTable = '';
  mocks.failCompletion = false;
  mocks.rpc.mockResolvedValue({
    data: 'synthetic-request',
    error: null,
  });
  mocks.from.mockImplementation((table: string) => {
    let status: string | undefined;
    const chain = {
      select: () => chain,
      order: () => chain,
      limit: () => chain,
      gt: () => chain,
      eq: () => chain,
      in: () => chain,
      or: () => chain,
      update: (value: { status: string }) => {
        status = value.status;
        mocks.update(value);
        return chain;
      },
      single: async () => ({
        data: status
          ? { id: 'synthetic-request' }
          : table === 'profiles'
            ? { id: 'synthetic-user' }
            : null,
        error:
          status === 'completed' && mocks.failCompletion
            ? { message: 'Unavailable' }
            : null,
      }),
      then: (resolve: (result: unknown) => unknown) =>
        Promise.resolve(
          resolve({
            data: [],
            error:
              table === mocks.failedTable
                ? { message: 'Synthetic unavailable category' }
                : null,
          })
        ),
    };
    return chain;
  });
});
it('rejects and records an incomplete export instead of returning empty payment records as complete', async () => {
  mocks.failedTable = 'escrow_transactions';
  await expect(call()).rejects.toThrow('complete export is unavailable');
  expect(mocks.update).toHaveBeenCalledWith(
    expect.objectContaining({ status: 'rejected' })
  );
  expect(mocks.update).not.toHaveBeenCalledWith(
    expect.objectContaining({ status: 'completed' })
  );
});
it('only marks completed after all categories are read successfully', async () => {
  const response = await call();
  expect(response.status).toBe(200);
  expect((await response.json()).data.data.users).toEqual([
    { id: 'synthetic-user' },
  ]);
  expect(mocks.update).toHaveBeenCalledWith(
    expect.objectContaining({ status: 'completed' })
  );
});

it('fences interrupted finalisation and releases the synchronous lease before retry', async () => {
  mocks.failCompletion = true;
  await expect(call()).rejects.toThrow('complete export is unavailable');
  expect(mocks.update).toHaveBeenLastCalledWith(
    expect.objectContaining({ status: 'rejected' })
  );
  mocks.failCompletion = false;
  const response = await call();
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(mocks.rpc).toHaveBeenCalledWith(
    'start_synchronous_portability_export',
    { p_user_id: 'synthetic-user' }
  );
});
it('does not change a pending request when another process owns the lease', async () => {
  mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
  await expect(call()).rejects.toThrow('15 minutes');
  expect(mocks.update).not.toHaveBeenCalled();
});
