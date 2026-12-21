import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  render,
  fireEvent,
  screen,
  waitFor,
  cleanup,
} from '@testing-library/react';
import { UploadSection } from './UploadSection';

vi.mock('@/components/ui/MotionDiv', () => ({
  MotionDiv: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

let allow: (stream: MediaStream) => void;
const stop = vi.fn();
const stream = {
  getTracks: () => [{ stop }],
  getVideoTracks: () => [],
} as unknown as MediaStream;
const media = vi.fn(
  () =>
    new Promise<MediaStream>((resolve) => {
      allow = resolve;
    })
);
const revoked = vi.fn();
const original = new File(['photo'], 'first.jpg', { type: 'image/jpeg' });
const onImagesSelected = vi.fn(),
  onAnalyze = vi.fn();

function mount(files: File[] = []) {
  return render(
    <UploadSection
      uploadState='idle'
      uploadedImages={files}
      onImagesSelected={onImagesSelected}
      onAnalyze={onAnalyze}
      errorMessage=''
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: media } });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:local');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revoked);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('stops camera access granted after cancellation', async () => {
  mount();
  fireEvent.click(screen.getByText('Start camera scan'));
  expect(media).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
  fireEvent.click(screen.getByText('Cancel scan'));
  allow(stream);
  await waitFor(() => expect(stop).toHaveBeenCalledOnce());
  expect(onImagesSelected).not.toHaveBeenCalled();
});
it('releases file playback on unmount', () => {
  const view = mount();
  fireEvent.change(screen.getByLabelText('Choose wall video'), {
    target: {
      files: [new File(['clip'], 'clip.webm', { type: 'video/webm' })],
    },
  });
  view.unmount();
  expect(revoked).toHaveBeenCalledWith('blob:local');
  expect(media).not.toHaveBeenCalled();
});
it('adds only reviewed frames alongside the existing photo, with no automatic upload', async () => {
  const pixels = new Uint8ClampedArray(160 * 160 * 4).fill(180);
  pixels.fill(85, 0, 160 * 80 * 4);
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage,
    getImageData: () => ({ data: pixels }),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
    done(new Blob(['frame'], { type: 'image/jpeg' }))
  );
  mount([original, original]);
  fireEvent.click(screen.getByText('Start camera scan'));
  const video = screen.getByLabelText('Wall scan preview');
  Object.defineProperties(video, {
    srcObject: { value: null, writable: true },
    play: { value: async () => {} },
    videoWidth: { value: 640 },
    videoHeight: { value: 480 },
    readyState: { value: 4 },
    ended: { value: false },
  });
  allow(stream);
  await waitFor(() => expect(drawImage).toHaveBeenCalled());
  fireEvent.click(screen.getByText('Finish scan'));
  await screen.findByText('Review your wall scan');
  expect(stop).toHaveBeenCalledOnce();
  expect(onImagesSelected).not.toHaveBeenCalled();
  expect(screen.getByText('Add selected views (0)')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { pressed: false }));
  fireEvent.click(screen.getByText('Add selected views (1)'));
  expect(onImagesSelected).toHaveBeenCalledWith([
    original,
    original,
    expect.objectContaining({ type: 'image/jpeg' }),
  ]);
  expect(onAnalyze).not.toHaveBeenCalled();
});
it('hides scan controls once three photos are attached', () => {
  mount([original, original, original]);
  expect(screen.queryByText('Start camera scan')).toBeNull();
});
