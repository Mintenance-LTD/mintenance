// @vitest-environment node
import { NextRequest } from 'next/server';
import { vi, it, expect, beforeEach, afterEach } from 'vitest';
import { POST } from '@/app/api/building-surveyor/assess/route';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  budget: vi.fn(),
  rate: vi.fn(),
  observe: vi.fn(),
  sign: vi.fn(),
  dependencies: vi.fn(),
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, handler: unknown) => handler,
}));
vi.mock('@/lib/api/supabaseServer', () => ({ serverSupabase: {} }));
vi.mock('@/lib/ai/cost-budget', () => ({ checkAICostBudget: mocks.budget }));
vi.mock('@/lib/rate-limiter', () => ({
  rateLimiter: { checkRateLimit: mocks.rate },
}));
vi.mock('@/app/api/building-surveyor/assess/_anchor-authorization', () => ({
  authorizeAssessmentAnchors: mocks.authorize,
}));
vi.mock('@/app/api/building-surveyor/assess/_deps', () => ({
  loadDependencies: mocks.dependencies,
}));
vi.mock('@/app/api/building-surveyor/assess/_observe-assessment', () => ({
  assessVisibleEvidence: mocks.observe,
}));
vi.mock('@/lib/api/assessment-storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/assessment-storage')>()),
  resignAssessmentUrls: mocks.sign,
}));

const origin = 'https://pzothyoipifjwnypzcuv.supabase.co';
const photo =
  origin +
  '/storage/v1/object/sign/assessment-photos/quick-ai/owner/1.jpg?token=synthetic';
const body = {
  imageUrls: [photo],
  analysisConsent: 'quick-photos-v1',
  context: { propertyDetails: 'Synthetic private notes' },
};
const check = (payload: unknown) =>
  (
    POST as unknown as (req: NextRequest, context: unknown) => Promise<Response>
  )(
    new NextRequest('https://example.test/api/building-surveyor/assess', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
    { user: { id: 'owner' } }
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('MINT_QA_AI_GATEWAY', 'true');
  vi.stubEnv('MINTENANCE_QA_PREVIEW', 'true');
  vi.stubEnv('VERCEL_ENV', 'preview');
  vi.stubEnv('VERCEL_OIDC_TOKEN', 'synthetic-only');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', origin);
  vi.stubEnv('MINT_OBSERVATION_GATE_ENABLED', 'true');
  vi.stubEnv('OPENAI_API_KEY', '');
  mocks.rate.mockResolvedValue({ allowed: true });
  mocks.budget.mockResolvedValue({ allowed: true });
  mocks.sign.mockResolvedValue([photo]);
  mocks.observe.mockResolvedValue({ protocol: 'observation-only-v1' });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it('authorises photos and uses only the observation path without forwarding notes or credentials', async () => {
  const response = await check(body);
  expect(response.status).toBe(200);
  expect(mocks.authorize).toHaveBeenCalledOnce();
  expect(mocks.sign).toHaveBeenCalledWith([photo], 600);
  expect(mocks.observe).toHaveBeenCalledWith(
    expect.objectContaining({
      apiKey: null,
      userId: 'owner',
      imageUrls: [photo],
    })
  );
  expect(JSON.stringify(mocks.observe.mock.calls)).not.toMatch(
    /Synthetic private notes|synthetic-only/
  );
  expect(mocks.dependencies).not.toHaveBeenCalled();
});
it('does not assess users without a deliberate check or photos outside the current account', async () => {
  await expect(check({ imageUrls: [photo] })).rejects.toThrow(/Choose/);
  await expect(
    check({ ...body, imageUrls: [photo.replace('/owner/', '/other/')] })
  ).rejects.toThrow(/own check/);
  await expect(
    check({
      ...body,
      imageUrls: [photo.replace(origin, 'https://other.example')],
    })
  ).rejects.toThrow(/own check/);
  expect(mocks.sign).not.toHaveBeenCalled();
  expect(mocks.observe).not.toHaveBeenCalled();
});
it('fails closed without deployment identity and honours the AI budget and rate limit', async () => {
  mocks.rate.mockResolvedValueOnce({ allowed: false });
  expect((await check(body)).status).toBe(429);
  mocks.budget.mockResolvedValueOnce({
    allowed: false,
    reason: 'check_failed',
  });
  expect((await check(body)).status).toBe(503);
  vi.stubEnv('VERCEL_OIDC_TOKEN', '');
  expect((await check(body)).status).toBe(503);
  expect(mocks.observe).not.toHaveBeenCalled();
  expect(mocks.dependencies).not.toHaveBeenCalled();
});
