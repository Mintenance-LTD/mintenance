import { afterEach, expect, it, vi } from 'vitest';
import { fetchWithOpenAIRetry } from './openai-rate-limit';
afterEach(() => vi.unstubAllGlobals());

it.each([
  { type: 'insufficient_quota' },
  { code: 'credit_balance_exhausted' },
  { code: 'billing_hard_limit_reached' },
])(
  'does not replay photo requests when provider funds are exhausted (%j)',
  async (error) => {
    const request = vi.fn(async () =>
      Response.json(
        { error: { ...error, message: 'private account information' } },
        { status: 429 }
      )
    );
    vi.stubGlobal('fetch', request);
    await expect(
      fetchWithOpenAIRetry(
        'https://example.test',
        {},
        { maxAttempts: 2, baseDelayMs: 1 }
      )
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'AI analysis is temporarily unavailable',
    });
    expect(request).toHaveBeenCalledTimes(1);
  }
);
it('still retries transient throttling', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ error: { code: 'rate_limit_exceeded' } }, { status: 429 })
    )
    .mockResolvedValueOnce(Response.json({ ok: true }));
  vi.stubGlobal('fetch', request);
  const response = await fetchWithOpenAIRetry(
    'https://example.test',
    {},
    { maxAttempts: 1, baseDelayMs: 1 }
  );
  expect(response.status).toBe(200);
  expect(request).toHaveBeenCalledTimes(2);
});
