import {
  renderHook,
  act,
  render,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import { afterEach, vi, it, expect } from 'vitest';
import { useImageUpload } from '../useImageUpload';
import { useJobDraft } from '../useJobDraft';
import { RestoreCheckedPhotos } from '../../_components/restore-checked-photos';
import { submitJob } from '../../utils/submitJob';
vi.mock('@/lib/csrf-client', () => ({ getCsrfHeaders: async () => ({}) }));
vi.mock('../../utils/prepare-photo-upload', () => ({
  preparePhotoUpload: async (file: File) => file,
  photoUploadBatches: (files: File[]) => [files],
}));
const id = '11111111-1111-4111-8111-111111111111';
const form = {
  title: 'Repair a window',
  description: 'Small mark below the frame',
  category: 'carpentry',
  location: 'Leeds',
  property_id: id,
  requiredSkills: [],
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  sessionStorage.clear();
});
it('keeps private checks and job media separate, invalidating both on removal', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ urls: ['https://example.test/private'] }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ urls: ['https://example.test/job'] }),
    });
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('URL', {
    createObjectURL: () => 'blob:photo',
    revokeObjectURL: vi.fn(),
  });
  const { result } = renderHook(() => useImageUpload());
  act(() => {
    result.current.addFiles([
      new File(['photo'], 'one.jpg', { type: 'image/jpeg' }),
    ]);
  });
  expect(fetch).not.toHaveBeenCalled();
  await act(async () => {
    await result.current.uploadForAssessment();
  });
  expect(result.current.uploadedImages).toEqual([]);
  expect(fetch.mock.calls[0][0]).toBe('/api/assessments/photo-upload');
  await act(async () => {
    await result.current.uploadImages();
  });
  expect(result.current.assessmentImages).toEqual([
    'https://example.test/private',
  ]);
  expect(result.current.uploadedImages).toEqual(['https://example.test/job']);
  act(() => result.current.removeImage(0));
  expect(result.current.assessmentImages).toEqual([]);
  expect(result.current.uploadedImages).toEqual([]);
});
it('recovers the assessment reference only for the same account and draft', () => {
  const load = (user: string) =>
    renderHook(() => useJobDraft(user, '', form, vi.fn()));
  const first = load('owner');
  act(() => first.result.current.saveCheckId(id));
  first.result.current.submissionId();
  first.unmount();
  expect(load('other').result.current.checkId).toBeUndefined();
  expect(load('owner').result.current.checkId).toBe(id);
});
it('restores the checked photo as an editable file only when requested', async () => {
  const addFiles = vi.fn(() => true);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ images: [{ url: 'https://example.test/private' }] }),
    })
    .mockResolvedValueOnce({
      ok: true,
      blob: async () => new Blob(['photo'], { type: 'image/jpeg' }),
    });
  vi.stubGlobal('fetch', fetch);
  const screen = render(<RestoreCheckedPhotos id={id} addFiles={addFiles} />);
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button'));
  await waitFor(() =>
    expect(addFiles).toHaveBeenCalledWith([expect.any(File)])
  );
  expect(fetch.mock.calls[0][0]).toBe('/api/assessments/' + id + '/activity');
});
it.each([id, undefined])(
  'does not launch a background check at submit',
  async (aiAssessmentId) => {
    vi.stubEnv('NEXT_PUBLIC_GOOGLE_MAPS_API_KEY', '');
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ token: 'csrf' }),
      })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ job: { id } }) });
    vi.stubGlobal('fetch', fetch);
    const result = await submitJob({
      formData: form,
      photoUrls: ['https://example.test/job'],
      csrfToken: 'csrf',
      aiAssessmentId,
    });
    expect(result.success).toBe(true);
    expect(fetch.mock.calls.map((c) => c[0])).toEqual([
      '/api/csrf',
      '/api/jobs',
    ]);
    expect(
      JSON.parse(fetch.mock.calls[1][1].body).requirements?.ai_assessment_id
    ).toBe(aiAssessmentId);
  }
);
