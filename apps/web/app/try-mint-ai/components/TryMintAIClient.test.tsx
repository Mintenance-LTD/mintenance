import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TryMintAIClient } from './TryMintAIClient';
import { JPEG_PREFIX, MAX_REQUEST_BYTES } from './demo-images';

const mock = vi.hoisted(() => ({
  send: vi.fn(),
  revoke: vi.fn(),
  draw: vi.fn(),
}));
vi.mock('@/lib/hooks/useCSRF', () => ({ fetchWithCSRF: mock.send }));
vi.mock('./HeroSection', () => ({ HeroSection: () => null }));
vi.mock('./FeaturesGrid', () => ({ FeaturesGrid: () => null }));
vi.mock('./HowItWorksSection', () => ({ HowItWorksSection: () => null }));
vi.mock('./CTASection', () => ({ CTASection: () => null }));
vi.mock('./WallScanner', () => ({
  WallScanner: () => null,
  LocalPhoto: () => null,
}));
vi.mock('@/components/ui/MotionDiv', () => ({
  MotionDiv: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 4000;
      naturalHeight = 3000;
      async decode() {}
    }
  );
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = () => 'blob:synthetic';
      static revokeObjectURL = mock.revoke;
    }
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: mock.draw,
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
    (_type, quality) =>
      JPEG_PREFIX + 'A'.repeat(quality === 0.9 ? 1_400_000 : 1_365_000)
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function select(files: File[]) {
  fireEvent.change(screen.getByLabelText('Choose property damage photos'), {
    target: { files },
  });
}
function largeJpeg() {
  const file = new File(['synthetic'], 'image.jpg', { type: 'image/jpeg' });
  Object.defineProperty(file, 'size', { value: 10 * 1024 * 1024 });
  return file;
}
it('keeps a valid preview beside HEIC, removes it locally and sends nothing', () => {
  render(<TryMintAIClient />);
  select([
    largeJpeg(),
    new File(['demo'], 'phone.HEIC', { type: 'image/heic' }),
  ]);
  expect(screen.getByRole('alert').textContent).toMatch(/Export HEIC/);
  expect(screen.getByText(/OpenAI/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Remove image 1' }));
  expect(mock.send).not.toHaveBeenCalled();
  expect(mock.draw).not.toHaveBeenCalled();
});
it('bounds the total request, releases local URLs and keeps three maximum-size photos for retry', async () => {
  mock.send.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      decision: 'escalate',
      diagnosisStatus: 'not_established',
      action: 'review',
      signs: [],
    }),
  });
  render(<TryMintAIClient />);
  select([largeJpeg(), largeJpeg(), largeJpeg()]);
  expect(mock.send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Send for analysis' }));
  expect(await screen.findByText(/Photo check interrupted/)).toBeTruthy();
  expect(mock.draw).toHaveBeenCalledWith(expect.anything(), 0, 0, 1600, 1200);
  expect(mock.revoke).toHaveBeenCalledTimes(3);
  const body = mock.send.mock.calls[0][1].body;
  expect(Buffer.byteLength(body)).toBeLessThan(MAX_REQUEST_BYTES);
  expect(JSON.parse(body).imageUrls).toHaveLength(3);
  expect(JSON.parse(body).consent).toBe(true);
  fireEvent.click(
    screen.getByRole('button', { name: 'Retry sending for analysis' })
  );
  expect(
    await screen.findByRole('heading', {
      name: 'Arrange a professional inspection.',
    })
  ).toBeTruthy();
  expect(mock.send).toHaveBeenCalledTimes(2);
  expect(mock.revoke).toHaveBeenCalledTimes(6);
});
