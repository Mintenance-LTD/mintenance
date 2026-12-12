// @vitest-environment node
/**
 * REAL DATABASE integration test — verifies RLS policies on the `jobs` table.
 *
 * Unlike the mock-based tests in apps/web/__tests__/api/integration/, this test
 * connects to a running local Supabase instance and asserts actual database
 * behavior. This is the REFERENCE PATTERN for all future real-DB tests.
 *
 * Pattern:
 *   1. Skip the whole suite if local Supabase isn't running (no CI breakage)
 *   2. Create test users via service-role client (bypasses RLS)
 *   3. Act as each user with an authenticated anon client (subject to RLS)
 *   4. Assert what the user CAN and CANNOT see/do
 *   5. Clean up in afterAll() — every fixture returns a cleanup function
 *
 * Run locally with:
 *   supabase start              # if not already running
 *   npm run test:integration    # from apps/web
 *
 * See docs/TESTING_INTEGRATION.md for the full guide.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createServiceClient,
  createAnonClient,
  createAuthenticatedClient,
  isLocalSupabaseAvailable,
} from '../../test/integration/supabase-test-client';
import {
  createTestUser,
  createTestJob,
  type TestUser,
  type TestJob,
} from '../../test/integration/fixtures';

// Integration tests are opt-in via INTEGRATION_TESTS=1 env var (set by
// `npm run test:integration`). This prevents CI false-failures in environments
// that don't provision Supabase, while guaranteeing they DO run when opted in.
describe('jobs table RLS (real DB)', () => {
  let homeownerA: TestUser;
  let homeownerB: TestUser;
  let contractor: TestUser;
  let jobA: TestJob;
  let homeownerAClient: SupabaseClient;
  let homeownerBClient: SupabaseClient;
  let contractorClient: SupabaseClient;

  beforeAll(async () => {
    // Assert Supabase is actually reachable — fail fast with a clear message
    // rather than letting every test produce a cryptic connection error.
    const available = await isLocalSupabaseAvailable();
    if (!available) {
      throw new Error(
        'INTEGRATION_TESTS=1 was set but Supabase is not reachable at ' +
          'http://localhost:54321. Run `supabase start` first.'
      );
    }
    homeownerA = await createTestUser({ role: 'homeowner' });
    homeownerB = await createTestUser({ role: 'homeowner' });
    contractor = await createTestUser({ role: 'contractor' });

    jobA = await createTestJob({
      homeowner_id: homeownerA.id,
      title: 'itest_jobA_owned_by_homeownerA',
    });

    homeownerAClient = await createAuthenticatedClient(
      homeownerA.email,
      homeownerA.password
    );
    homeownerBClient = await createAuthenticatedClient(
      homeownerB.email,
      homeownerB.password
    );
    contractorClient = await createAuthenticatedClient(
      contractor.email,
      contractor.password
    );
  }, 30_000);

  afterAll(async () => {
    await jobA?.cleanup();
    await homeownerA?.cleanup();
    await homeownerB?.cleanup();
    await contractor?.cleanup();
  });

  it('homeowner can read their own job', async () => {
    const { data, error } = await homeownerAClient
      .from('jobs')
      .select('id, title, homeowner_id')
      .eq('id', jobA.id)
      .single();

    expect(error).toBeNull();
    expect(data).not.toBeNull();
    expect(data?.id).toBe(jobA.id);
    expect(data?.homeowner_id).toBe(homeownerA.id);
  });

  it('different homeowner CANNOT read another homeowner private job', async () => {
    const { data, error } = await homeownerBClient
      .from('jobs')
      .select('id')
      .eq('id', jobA.id)
      .maybeSingle();

    expect(error).toBeNull();
    expect(data).toBeNull();
  });

  it('unassigned contractors cannot read raw posted jobs', async () => {
    const { data, error } = await contractorClient
      .from('jobs')
      .select('id, title')
      .eq('id', jobA.id)
      .maybeSingle();

    expect(error).toBeNull();
    expect(data).toBeNull();
  });

  it('anonymous client CANNOT read any job', async () => {
    // RLS policy requires TO authenticated — anon role should see nothing.
    const anonClient = createAnonClient();

    const { data } = await anonClient
      .from('jobs')
      .select('id')
      .eq('id', jobA.id)
      .maybeSingle();

    expect(data).toBeNull();
  });

  it('requires server-mediated updates for both owners and unrelated users', async () => {
    for (const client of [homeownerAClient, homeownerBClient]) {
      const { error } = await client
        .from('jobs')
        .update({ title: 'itest_direct_edit' })
        .eq('id', jobA.id);
      expect(error?.code).toBe('42501');
    }

    const { data, error } = await createServiceClient()
      .from('jobs')
      .select('title, status')
      .eq('id', jobA.id)
      .single();
    expect(error).toBeNull();
    expect(data).toEqual({
      title: 'itest_jobA_owned_by_homeownerA',
      status: 'posted',
    });
  });
});
