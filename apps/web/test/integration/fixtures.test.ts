// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'crypto';
import { createServiceClient } from './supabase-test-client';
import { createTestUser } from './fixtures';

vi.mock('crypto', () => ({ randomUUID: vi.fn() }));
vi.mock('./supabase-test-client', () => ({ createServiceClient: vi.fn() }));

const reservation = 'ab9f945e-1577-487a-932f-47c51ce8d6c4';
const rpc = vi.fn();
const createUser = vi.fn();
const update = vi.fn();
const eq = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(randomUUID).mockReturnValue(reservation);
  rpc.mockResolvedValue({ data: reservation, error: null });
  vi.mocked(createServiceClient).mockReturnValue({
    rpc,
    auth: { admin: { createUser } },
    from: vi.fn().mockReturnValue({ update }),
  } as unknown as ReturnType<typeof createServiceClient>);
  createUser.mockImplementation(async ({ id, email }) => ({
    data: { user: { id, email } },
    error: null,
  }));
  update.mockReturnValue({ eq });
  eq.mockResolvedValue({ error: null });
});

describe('integration Auth fixture password policy', () => {
  for (const role of ['homeowner', 'contractor', 'admin'] as const) {
    it.each([
      'abcdefab-abcd-4abc-8abc-abcdefabcdef',
      '00000000-0000-4000-8000-000000000000',
    ] as const)(
      `meets all required classes for ${role} with UUID %s`,
      async (uuid) => {
        vi.mocked(randomUUID).mockReturnValue(uuid);

        const user = await createTestUser({ role });
        const submitted = createUser.mock.calls[0][0];

        // Exercise the actual password sent to Auth, including the no-digit UUID case.
        expect(submitted.password.length).toBeGreaterThanOrEqual(12);
        expect(submitted.password).toMatch(/[a-z]/);
        expect(submitted.password).toMatch(/[A-Z]/);
        expect(submitted.password).toMatch(/[0-9]/);
        expect(submitted.password).toMatch(/[!@#$%^&*()_+\-=]/);
        expect(user.password).toBe(submitted.password);
        expect(rpc).toHaveBeenCalledWith('issue_registration_admission', {
          p_email: user.email,
          p_purpose: 'fixture',
        });
        expect(submitted).toMatchObject({
          id: reservation,
          email: user.email,
          email_confirm: true,
          user_metadata: { role, test_user: true },
        });
        expect(update).toHaveBeenCalledWith({
          role,
          first_name: `itest_${role}`,
          last_name: 'test',
        });
      }
    );
  }

  it('does not create an account if the reservation fails', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } });
    await expect(createTestUser({ role: 'admin' })).rejects.toThrow(
      'reservation failed'
    );
    expect(createUser).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('does not update an account outside the reservation', async () => {
    createUser.mockResolvedValueOnce({
      data: { user: { id: 'unexpected' } },
      error: null,
    });
    await expect(createTestUser({ role: 'admin' })).rejects.toThrow(
      'Failed to create test user'
    );
    expect(update).not.toHaveBeenCalled();
  });

  it('retains random variation when an explicit email is supplied', async () => {
    vi.mocked(randomUUID)
      .mockReturnValueOnce('abcdefab-abcd-4abc-8abc-abcdefabcdef')
      .mockReturnValueOnce('fedcbafe-abcd-4abc-8abc-abcdefabcdef');

    const first = await createTestUser({
      role: 'contractor',
      email: 'itest_abcdefab-abcd-4abc-8abc-abcdefabcdef@test.local',
    });
    const second = await createTestUser({
      role: 'contractor',
      email: 'itest_fedcbafe-abcd-4abc-8abc-abcdefabcdef@test.local',
    });

    expect(first.password).not.toBe(second.password);
    expect(createUser).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        email: 'itest_abcdefab-abcd-4abc-8abc-abcdefabcdef@test.local',
        password: first.password,
      })
    );
    expect(createUser).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        email: 'itest_fedcbafe-abcd-4abc-8abc-abcdefabcdef@test.local',
        password: second.password,
      })
    );
  });
});
