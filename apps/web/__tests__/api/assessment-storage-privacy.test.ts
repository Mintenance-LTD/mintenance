import { beforeEach, afterEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ sign: vi.fn(), assessment: vi.fn() }));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: {
    storage: { from: () => ({ createSignedUrl: mocks.sign }) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: mocks.assessment }) }),
    }),
  },
}));
import {
  extractAssessmentPath,
  resignAssessmentUrls,
} from '@/lib/api/assessment-storage';
beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://storage.example.test');
  mocks.sign.mockReset().mockResolvedValue({
    data: { signedUrl: 'https://fresh.test/photo' },
    error: null,
  });
  mocks.assessment.mockReset().mockResolvedValue({
    data: { user_id: 'owner', property_id: 'property', job_id: null },
    error: null,
  });
});
afterEach(() => vi.unstubAllEnvs());
it.each([
  'https://storage.example.test.attacker.test/storage/v1/object/sign/assessment-photos/assessments/one/photo.jpg',
  'https://user:pass@storage.example.test/storage/v1/object/sign/assessment-photos/assessments/one/photo.jpg',
  'https://storage.example.test/storage/v1/object/sign/assessment-photos/assessments/one/%252e%252e/photo.jpg',
  'assessments/one/../two/photo.jpg',
  'assessments/one/%2e%2e/photo.jpg',
  'javascript:alert(1)',
  'https://storage.example.test/storage/v1/object/sign/assessment-photos/%invalid',
])('rejects unsafe photo reference %s', (value) =>
  expect(extractAssessmentPath(value)).toBeNull()
);
it('renews an owned legacy link without trusting the old token', async () => {
  const result = await resignAssessmentUrls(
    [
      'https://storage.example.test/storage/v1/object/sign/assessment-photos/assessments/one/photo.jpg?token=expired',
    ],
    3600,
    'one'
  );
  expect(result).toEqual(['https://fresh.test/photo']);
  expect(mocks.sign).toHaveBeenCalledWith('assessments/one/photo.jpg', 3600);
});
it('never signs another assessment file even with a valid storage URL', async () => {
  expect(
    await resignAssessmentUrls(['assessments/two/photo.jpg'], 3600, 'one')
  ).toEqual([]);
  expect(mocks.sign).not.toHaveBeenCalled();
});
it('does not return the old URL after signing fails', async () => {
  mocks.sign.mockResolvedValue({
    data: null,
    error: { message: 'Object not found' },
  });
  expect(
    await resignAssessmentUrls(['assessments/one/photo.jpg'], 3600, 'one')
  ).toEqual([]);
});
it.each(['quick-ai/owner/photo.jpg', 'quick-ai/property-123456/photo.jpg'])(
  'preserves linked legacy walkthrough photo %s',
  async (path) => {
    expect(await resignAssessmentUrls([path], 3600, 'one')).toEqual([
      'https://fresh.test/photo',
    ]);
  }
);
it.each(['quick-ai/stranger/photo.jpg', 'quick-ai/property-other/photo.jpg'])(
  'does not sign unrelated legacy folder %s',
  async (path) => {
    expect(await resignAssessmentUrls([path], 3600, 'one')).toEqual([]);
    expect(mocks.sign).not.toHaveBeenCalled();
  }
);

const owner = '11111111-1111-4111-8111-111111111111';
const assessment = '22222222-2222-4222-8222-222222222222';
const prefix = 'https://storage.example.test/storage/v1/object/sign/';
const oldJob =
  'job-photos/bathroom.jpg-' + owner + '-1767812345678-abc123.webp';
const oldQa = owner + '/qa-capture-' + assessment + '.png';
it.each([
  ['Job-storage', oldJob],
  ['assessment-photos', oldQa],
])(
  'renews a verified stored %s image for a short time',
  async (bucket, path) => {
    const url = prefix + bucket + '/' + path + '?token=expired';
    expect(await resignAssessmentUrls([url], 86400, assessment, owner)).toEqual(
      ['https://fresh.test/photo']
    );
    expect(mocks.sign).toHaveBeenCalledWith(path, 3600);
  }
);
it('restricts old photos to owner-checked reads, the original project and the matching path', async () => {
  const url = prefix + 'Job-storage/' + oldJob;
  expect(await resignAssessmentUrls([url], 3600, assessment)).toEqual([]);
  expect(
    await resignAssessmentUrls([url], 3600, assessment, assessment)
  ).toEqual([]);
  expect(
    await resignAssessmentUrls(
      [prefix + 'assessment-photos/' + oldQa],
      3600,
      owner,
      owner
    )
  ).toEqual([]);
  for (const invalid of [
    url.replace('storage.example.test', 'foreign.test'),
    url.replace('job-photos', 'other/../job-photos'),
    url.replace('.webp', '.svg'),
    url.replaceAll('bathroom', '%2F'),
  ]) {
    expect(
      await resignAssessmentUrls([invalid], 3600, assessment, owner)
    ).toEqual([]);
  }
  expect(mocks.sign).not.toHaveBeenCalled();
});

it('requires the exact homeowner attachment and a current authorised viewer for a shared job image', async () => {
  const viewerId = '33333333-3333-4333-8333-333333333333';
  const url = prefix + 'Job-storage/' + oldJob;
  const attachment = {
    file_type: 'image',
    uploaded_by: owner,
    file_url: url.replace('/sign/', '/public/'),
  };
  const data = {
    homeowner_id: owner,
    contractor_id: viewerId,
    job_attachments: [attachment],
  };
  const read = (admin = false) =>
    resignAssessmentUrls([url], 7200, assessment, viewerId, {
      jobId: 'job',
      viewerId,
      admin,
    });
  mocks.assessment.mockResolvedValue({ data });
  expect(await read()).toEqual(['https://fresh.test/photo']);
  expect(mocks.sign).toHaveBeenCalledWith(oldJob, 3600);
  mocks.assessment.mockResolvedValue({
    data: { ...data, contractor_id: null },
  });
  expect(await read()).toEqual([]);
  expect(await read(true)).toEqual(['https://fresh.test/photo']);
  for (const change of [
    { file_type: 'file' },
    { uploaded_by: viewerId },
    { file_url: url + '.other' },
    { file_url: url.replace('storage.example.test', 'other.test') },
  ]) {
    mocks.assessment.mockResolvedValue({
      data: { ...data, job_attachments: [{ ...attachment, ...change }] },
    });
    expect(await read(true)).toEqual([]);
  }
  mocks.assessment.mockResolvedValue({ data, error: { message: 'failed' } });
  expect(await read()).toEqual([]);
  expect(mocks.sign).toHaveBeenCalledTimes(2);
});
it('allows a historical QA retry only while the original owner and source image still match', async () => {
  const url = prefix + 'assessment-photos/' + oldQa;
  const read = () =>
    resignAssessmentUrls([url], 3600, owner, owner, {
      viewerId: owner,
      admin: false,
    });
  const data = {
    user_id: owner,
    assessment_images: [{ image_url: url + '?token=old' }],
  };
  mocks.assessment.mockResolvedValue({ data });
  expect(await read()).toEqual(['https://fresh.test/photo']);
  for (const change of [
    { user_id: assessment },
    { assessment_images: [] },
    { assessment_images: [{ image_url: url + '.other' }] },
  ]) {
    mocks.assessment.mockResolvedValue({ data: { ...data, ...change } });
    expect(await read()).toEqual([]);
  }
  expect(mocks.sign).toHaveBeenCalledTimes(1);
});
