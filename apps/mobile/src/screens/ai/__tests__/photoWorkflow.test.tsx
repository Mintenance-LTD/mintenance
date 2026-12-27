import type * as RN from 'react-native';
import { removeTemporary } from '../../../services/walkthrough/sampleSurface';
import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import {
  assessJobPhotos,
  photoCheckError,
  toMobileResult,
} from '../analyzeWithMintAI';
import {
  preparePhotoDraft,
  readPhotoDraft,
  forgetPhotoDraft,
} from '../photoJobDraft';
import { ReportObservation } from '../../../components/ai/ReportObservation';
import { mobileApiClient } from '../../../utils/mobileApiClient';

jest.mock('../../../services/walkthrough/sampleSurface', () => ({
  removeTemporary: jest.fn(),
}));
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  manipulateAsync: jest.fn(async (uri: string) => ({
    uri: uri + '.clean.jpg',
  })),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'request-id' }));
jest.mock('../../../utils/mobileApiClient', () => ({
  mobileApiClient: { postFormData: jest.fn(), post: jest.fn(), get: jest.fn() },
}));
const api = jest.mocked(mobileApiClient);
beforeEach(() => {
  jest.clearAllMocks();
  api.get.mockResolvedValue({ photoChecksEnabled: true });
});
function mockPhotoSize() {
  const native = jest.requireActual<typeof RN>('react-native');
  jest.replaceProperty(native, 'Image', {
    getSize: async () => ({ width: 2000, height: 1200 }),
  } as unknown as typeof RN.Image);
}
afterEach(() => jest.restoreAllMocks());
it('uploads each file privately before passing only returned URLs to assessment', async () => {
  mockPhotoSize();
  const urls = ['https://media.example/1', 'https://media.example/2'];
  api.postFormData
    .mockResolvedValueOnce({ urls: [urls[0]] })
    .mockResolvedValueOnce({ urls: [urls[1]] });
  api.post.mockResolvedValueOnce({
    assessmentId: 'case',
    damageAssessment: { damageType: 'water_damage' },
  });
  const response = await assessJobPhotos(
    ['file:///1.jpg', 'content://gallery/2.png'],
    '  Below the window '
  );
  expect(removeTemporary).toHaveBeenCalledWith('file:///1.jpg.clean.jpg');
  expect(removeTemporary).toHaveBeenCalledWith(
    'content://gallery/2.png.clean.jpg'
  );
  expect(removeTemporary).not.toHaveBeenCalledWith('file:///1.jpg');
  expect(api.postFormData).toHaveBeenCalledTimes(2);
  expect(api.postFormData).toHaveBeenCalledWith(
    '/api/assessments/photo-upload',
    expect.any(FormData),
    60000
  );
  expect(api.post).toHaveBeenCalledWith(
    '/api/building-surveyor/assess',
    {
      imageUrls: urls,
      analysisConsent: 'quick-photos-v1',
      domain: 'building',
      context: {
        propertyDetails: 'Below the window',
        propertyType: 'residential',
      },
    },
    { timeout: 300000 }
  );
  expect(response).toMatchObject({
    assessmentId: 'case',
    damageType: 'water damage',
  });
});
it.each([
  { urls: [] },
  { urls: ['file:///a.jpg'] },
  { urls: ['https://media.example/a'], skipped: [0] },
])('never assesses a missing or incomplete upload', async (data) => {
  mockPhotoSize();
  api.postFormData.mockResolvedValueOnce(data);
  await expect(assessJobPhotos(['file:///a.jpg'])).rejects.toThrow();
  expect(api.post).not.toHaveBeenCalled();
});
it('keeps hazard warnings during abstention and suppresses speculative advice', () => {
  expect(
    toMobileResult({
      needsOnsiteInspection: true,
      safetyHazards: {
        hasCriticalHazards: true,
        hazards: [{ description: 'Reported hazard' }],
      },
      contractorAdvice: { repairNeeded: ['Guess'] },
    })
  ).toMatchObject({ warnings: ['Reported hazard'], recommendedActions: [] });
  expect(() =>
    toMobileResult({
      protocol: 'observation-only-v1',
      assessmentId: 'id',
      visualEvidence: { photos: [] },
    })
  ).toThrow();
});
it('binds photo handoff to the account and expires or clears it', () => {
  const key = preparePhotoDraft('alice', 'file:///photo', null);
  expect(readPhotoDraft(key, 'bob')).toBeUndefined();
  expect(readPhotoDraft(key, 'alice')?.uri).toBe('file:///photo');
  forgetPhotoDraft(key);
  expect(readPhotoDraft(key, 'alice')).toBeUndefined();
  const second = preparePhotoDraft('alice', 'file:///2', null);
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 301000);
  try {
    expect(readPhotoDraft(second, 'alice')).toBeUndefined();
  } finally {
    clock.mockRestore();
  }
});
it('requires photo-linked corrections and retries with the same request ID', async () => {
  api.get.mockResolvedValueOnce({
    sourceFingerprint: 'fingerprint',
    images: [{ id: 'real-id', url: 'https://media.example/a' }],
  });
  api.post
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ success: true });
  const view = render(<ReportObservation id='case' />);
  fireEvent.press(view.getByText('Report a correction'));
  fireEvent.press(await view.findByText('Save correction'));
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.press(view.getByLabelText('Photo 1'));
  fireEvent.press(view.getByText('Visible issue'));
  fireEvent.changeText(
    view.getByLabelText('Correction details'),
    'A mark on the wall'
  );
  fireEvent.press(view.getByText('Save correction'));
  await waitFor(() => expect(view.getByText(/Unable to confirm/)).toBeTruthy());
  fireEvent.press(view.getByText('Save correction'));
  expect(await view.findByText(/Correction recorded/)).toBeTruthy();
  expect(api.post.mock.calls[0]).toEqual(api.post.mock.calls[1]);
  expect(api.post).toHaveBeenCalledWith(
    '/api/assessments/case/activity',
    expect.objectContaining({
      kind: 'correction',
      outcome: 'visible_defect',
      evidenceImageIds: ['real-id'],
      sourceFingerprint: 'fingerprint',
      requestId: 'request-id',
    })
  );
});

it.each([
  Object.assign(new Error('aborted'), { name: 'AbortError' }),
  new Error('Request timeout'),
  { statusCode: 408 },
  { statusCode: 504 },
])('recognises an upload or analysis timeout (%j)', (error) => {
  expect(photoCheckError(error)).toMatch(/timed out/);
});

it('distinguishes recapture from an unavailable service', () => {
  expect(photoCheckError({ statusCode: 503 })).toMatch(
    /temporarily unavailable/
  );
  expect(photoCheckError({ statusCode: 503 })).not.toMatch(
    /connection|evidence|lighting/
  );
  expect(photoCheckError({ statusCode: 422 })).toMatch(/More evidence/);
  expect(photoCheckError(new Error('offline'))).toMatch(/unavailable/);
});

it('retains the exact assessment reference and editable description without putting it in navigation', () => {
  const result = {
    assessmentId: 'case',
    damageType: 'staining',
    category: 'staining',
    recommendedActions: [],
  };
  const key = preparePhotoDraft('owner', 'file:///wall.jpg', result);
  expect(key).not.toContain('wall.jpg');
  const draft = readPhotoDraft(key, 'owner');
  expect(draft?.result?.assessmentId).toBe('case');
  expect(draft?.description).toMatch(/staining/);
  forgetPhotoDraft(key);
});

it('does not send photos to an environment without AI', async () => {
  api.get.mockResolvedValueOnce({ photoChecksEnabled: false });
  const result = await assessJobPhotos(['file:///private.jpg']).catch(
    photoCheckError
  );
  expect(result).toMatch(/not enabled/);
  expect(api.get).toHaveBeenCalledWith(
    '/api/assessments/availability',
    expect.anything()
  );
  expect(api.postFormData).not.toHaveBeenCalled();
  expect(api.post).not.toHaveBeenCalled();
});

it('does not forward any photos on partial failure and removes both temporary files', async () => {
  mockPhotoSize();
  api.postFormData
    .mockResolvedValueOnce({ urls: ['https://storage.example/1'] })
    .mockRejectedValueOnce({ statusCode: 502 });
  const result = await assessJobPhotos([
    'file:///1.jpg',
    'file:///2.jpg',
  ]).catch(photoCheckError);
  expect(result).toMatch(/upload failed/i);
  expect(removeTemporary).toHaveBeenCalledTimes(2);
  expect(api.post).not.toHaveBeenCalled();
});

it('labels invalid image formats separately from outages', () => {
  expect(photoCheckError({ statusCode: 400 })).toMatch(/could not be read/);
  expect(photoCheckError({ statusCode: 413 })).toMatch(/too large/);
  expect(
    photoCheckError({ statusCode: 503, code: 'PHOTO_CHECK_DISABLED' })
  ).toMatch(/not enabled/);
});

it.each([
  {
    damageAssessment: { damageType: 'crack' },
    contractorAdvice: { repairNeeded: [{ text: 'fix' }] },
  },
  {
    damageAssessment: { damageType: 'crack' },
    safetyHazards: { hazards: [null] },
  },
  {
    damageAssessment: { damageType: 'crack' },
    probableCause: { value: 'uncertain' },
  },
])(
  'prevents a malformed provider value reaching the native renderer',
  (result) => {
    expect(() => toMobileResult(result)).toThrow('Invalid photo evidence.');
  }
);

it('shares only four photos and 1,000 description characters with the assessment route', async () => {
  mockPhotoSize();
  for (let i = 0; i < 4; i++)
    api.postFormData.mockResolvedValueOnce({
      urls: ['https://storage.example/' + i],
    });
  api.post.mockResolvedValueOnce({ damageAssessment: { damageType: 'damp' } });
  await assessJobPhotos(['1', '2', '3', '4', '5'], 'a'.repeat(1001));
  expect(api.postFormData).toHaveBeenCalledTimes(4);
  expect(api.post).toHaveBeenCalledWith(
    '/api/building-surveyor/assess',
    expect.objectContaining({
      context: expect.objectContaining({ propertyDetails: 'a'.repeat(1000) }),
    }),
    expect.anything()
  );
});
