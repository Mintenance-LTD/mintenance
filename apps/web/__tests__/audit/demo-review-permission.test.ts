import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { InsufficientEvidenceError } from '@mintenance/shared';
import {
  JPEG_PREFIX,
  selectPhotos,
  MAX_REQUEST_BYTES,
} from '@/app/try-mint-ai/components/demo-images';
const mocks = vi.hoisted(() => ({ assessDamage: vi.fn(), from: vi.fn() }));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_config: unknown, handler: unknown) => handler,
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from: mocks.from },
}));
vi.mock('@/lib/services/building-surveyor', () => ({
  BuildingSurveyorService: { assessDamage: mocks.assessDamage },
}));
import { POST } from '@/app/api/building-surveyor/demo/route';
import { POST as demoFeedback } from '@/app/api/building-surveyor/demo-feedback/route';
import { POST as maintenanceFeedback } from '@/app/api/maintenance/feedback/route';
function request(body: unknown) {
  return new NextRequest('https://example.test/api/building-surveyor/demo', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
const context = { params: Promise.resolve({}) };
let photo: string;
beforeAll(async () => {
  const jpeg = await sharp({
    create: { width: 100, height: 100, channels: 3, background: 'white' },
  })
    .withMetadata()
    .jpeg()
    .toBuffer();
  photo = JPEG_PREFIX + jpeg.toString('base64');
});
beforeEach(() => vi.clearAllMocks());
it('preserves valid mixed selections and rejects unsupported HEIC before upload', () => {
  const good = new File(['data'], 'image.jpg', { type: 'image/jpeg' });
  const bad = new File(['data'], 'image.HEIC', { type: 'image/heic' });
  const result = selectPhotos([good], [bad, bad, good, good, good]);
  expect(result.photos).toEqual([good, good, good]);
  expect(result.errors.join(' ')).toMatch(/HEIC.*three/);
});
it('requires permission and only accepts bounded JPEG input', async () => {
  for (const body of [
    { imageUrls: [photo] },
    { consent: true, imageUrls: ['https://example.test/a'] },
    { consent: true, imageUrls: [JPEG_PREFIX + 'AAAA'] },
  ]) {
    expect((await POST(request(body), context)).status).toBe(400);
  }
  expect(
    (
      await POST(
        request({ consent: true, imageUrls: ['x'.repeat(MAX_REQUEST_BYTES)] }),
        context
      )
    ).status
  ).toBe(413);
  expect(mocks.assessDamage).not.toHaveBeenCalled();
});
it('removes metadata and returns only the approved evidence fields without writing a guest record', async () => {
  mocks.assessDamage.mockResolvedValueOnce({
    decisionResult: { decision: 'escalate' },
    visualEvidence: {
      photos: [
        {
          observation: {
            observations: [{ kind: 'crack', description: 'invented details' }],
          },
        },
      ],
    },
    probableCause: 'unverified',
    contractorAdvice: { estimatedCost: { min: 100, max: 200 } },
  });
  const response = await POST(
    request({ consent: true, imageUrls: [photo] }),
    context
  );
  expect(await response.json()).toEqual({
    action: 'review',
    signs: ['crack'],
    decision: 'escalate',
    diagnosisStatus: 'not_established',
  });
  const cleaned = mocks.assessDamage.mock.calls[0][0][0];
  expect(
    (
      await sharp(
        Buffer.from(cleaned.slice(JPEG_PREFIX.length), 'base64')
      ).metadata()
    ).exif
  ).toBeUndefined();
  expect(mocks.from).not.toHaveBeenCalled();
});
it('returns a retake action instead of a technical error on insufficient evidence', async () => {
  mocks.assessDamage.mockRejectedValueOnce(new InsufficientEvidenceError());
  const response = await POST(
    request({ consent: true, imageUrls: [photo] }),
    context
  );
  expect(await response.json()).toMatchObject({ action: 'retake' });
});
it('holds both feedback paths before any data is read or saved', async () => {
  for (const route of [demoFeedback, maintenanceFeedback])
    await expect(route(request({}), context)).rejects.toMatchObject({
      statusCode: 503,
    });
  expect(mocks.from).not.toHaveBeenCalled();
});
