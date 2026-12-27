// @vitest-environment node
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import {
  assessmentProvider,
  requestQaPhotoObservation,
} from './qa-photo-gateway';

const origin = 'https://pzothyoipifjwnypzcuv.supabase.co';
const signed =
  origin +
  '/storage/v1/object/sign/assessment-photos/quick-ai/user-1/photo.png?token=storage-reference';
const fetchMock = vi.fn();
const signal = new AbortController().signal;
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('MINT_QA_AI_GATEWAY', 'true');
  vi.stubEnv('MINTENANCE_QA_PREVIEW', 'true');
  vi.stubEnv('VERCEL_ENV', 'preview');
  vi.stubEnv('VERCEL_OIDC_TOKEN', 'synthetic-only');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', origin);
  vi.stubEnv('MINT_OBSERVATION_GATE_ENABLED', 'true');
  vi.stubEnv('OPENAI_API_KEY', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([
  ['MINT_QA_AI_GATEWAY', 'false'],
  ['MINTENANCE_QA_PREVIEW', 'false'],
  ['VERCEL_ENV', 'production'],
  ['VERCEL_ENV', 'development'],
  ['VERCEL_OIDC_TOKEN', ''],
  ['NEXT_PUBLIC_SUPABASE_URL', origin + '.example.com'],
  ['MINT_OBSERVATION_GATE_ENABLED', 'false'],
])('cannot reach the gateway with invalid %s', async (name, value) => {
  vi.stubEnv(name, value);
  expect(assessmentProvider()).toBe('disabled');
  await expect(requestQaPhotoObservation(signed, signal)).rejects.toThrow(
    'off'
  );
  expect(fetchMock).not.toHaveBeenCalled();
});

it('uses the current hosted request identity without requiring a build token', async () => {
  vi.stubEnv('VERCEL_OIDC_TOKEN', undefined);
  const symbol = Symbol.for('@vercel/request-context');
  const previous = Object.getOwnPropertyDescriptor(globalThis, symbol);
  let token = 'first-request';
  Object.defineProperty(globalThis, symbol, {
    configurable: true,
    value: { get: () => ({ headers: { 'x-vercel-oidc-token': token } }) },
  });
  try {
    const bytes = await sharp({
      create: { width: 16, height: 16, channels: 3, background: '#eeeeee' },
    })
      .jpeg()
      .toBuffer();
    for (const value of ['first-request', 'next-request']) {
      token = value;
      expect(assessmentProvider()).toBe('qa-gateway');
      fetchMock
        .mockResolvedValueOnce(new Response(new Uint8Array(bytes)))
        .mockResolvedValueOnce(new Response('{}'));
      await requestQaPhotoObservation(signed, signal);
      expect(fetchMock.mock.lastCall?.[1].headers.Authorization).toBe(
        'Bearer ' + value
      );
    }
    token = '';
    expect(assessmentProvider()).toBe('disabled');
  } finally {
    if (previous) Object.defineProperty(globalThis, symbol, previous);
    else Reflect.deleteProperty(globalThis, symbol);
  }
});

it('does not alter direct production routing', () => {
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.stubEnv('OPENAI_API_KEY', 'synthetic-direct');
  expect(assessmentProvider()).toBe('openai');
  expect(fetchMock).not.toHaveBeenCalled();
});

it('rejects external URLs, public photos and missing signatures without fetching anything', async () => {
  for (const url of [
    signed.replace(origin, 'https://example.com'),
    signed.replace('/sign/', '/public/'),
    signed.split('?')[0]!,
  ]) {
    await expect(requestQaPhotoObservation(url, signal)).rejects.toThrow(
      'Invalid staging photo reference'
    );
  }
  expect(fetchMock).not.toHaveBeenCalled();
});

it('keeps bearer credentials scoped to a single gateway call, sending only a clean image and fixed prompt', async () => {
  const pixels = await sharp({
    create: { width: 32, height: 32, channels: 3, background: '#dddddd' },
  })
    .png()
    .toBuffer();
  fetchMock
    .mockResolvedValueOnce(new Response(new Uint8Array(pixels)))
    .mockResolvedValueOnce(new Response('{}', { status: 200 }));
  await requestQaPhotoObservation(signed, signal);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const [storage, storageOptions] = fetchMock.mock.calls[0]!;
  expect(String(storage)).toBe(signed);
  expect(storageOptions).toMatchObject({
    redirect: 'error',
    cache: 'no-store',
  });
  expect(storageOptions).not.toHaveProperty('headers');
  const [destination, gateway] = fetchMock.mock.calls[1]!;
  expect(destination).toBe('https://ai-gateway.vercel.sh/v1/chat/completions');
  expect(gateway).toMatchObject({
    redirect: 'error',
    cache: 'no-store',
    method: 'POST',
    headers: { Authorization: 'Bearer synthetic-only' },
  });
  const body = JSON.parse(gateway.body);
  expect(body).toMatchObject({
    model: 'openai/gpt-4o-mini',
    providerOptions: { gateway: { only: ['openai'] } },
    response_format: { type: 'json_object' },
    store: false,
    max_tokens: 1200,
    temperature: 0.1,
  });
  expect(body.messages[1].content[1].image_url.url).toMatch(
    /^data:image\/jpeg;base64,/
  );
  expect(gateway.body).not.toMatch(
    /synthetic-only|storage-reference|user-1|supabase.co/
  );
});

it('never sends unusable image bytes to the model', async () => {
  fetchMock.mockResolvedValueOnce(new Response('not an image'));
  await expect(requestQaPhotoObservation(signed, signal)).rejects.toThrow(
    'Invalid staging photo'
  );
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
