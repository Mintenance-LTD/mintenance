import { TextDecoder as NodeTextDecoder } from 'node:util';

const mockBytes = jest.fn();
const mockDelete = jest.fn();
const mockResize = jest.fn();

jest.mock('expo-file-system', () => ({
  File: class {
    private uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    bytes() {
      return mockBytes(this.uri);
    }
    delete() {
      mockDelete(this.uri);
    }
  },
}));
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  manipulateAsync: (...args: unknown[]) => mockResize(...args),
}));

it('loads and reads a real JPEG with only UTF-8 decoding and clears previews even on failure', async () => {
  // The old decoder constructed a Latin-1 TextDecoder during module evaluation.
  const original = Object.getOwnPropertyDescriptor(globalThis, 'TextDecoder');
  class Utf8Decoder extends NodeTextDecoder {
    constructor(label = 'utf-8') {
      if (!/^utf-?8$/i.test(label))
        throw new RangeError('Only UTF-8 supported');
      super('utf-8');
    }
  }
  Object.defineProperty(globalThis, 'TextDecoder', {
    configurable: true,
    value: Utf8Decoder,
  });
  try {
    await jest.isolateModulesAsync(async () => {
      const { sampleSurface } = await import('../sampleSurface');
      const { encode } = await import('jpeg-js');
      // Align both colours to JPEG block boundaries to avoid edge artefacts.
      const data = new Uint8Array(160 * 160 * 4);
      for (let i = 0; i < 160 * 160; i++) {
        data[i * 4 + (i < 160 * 80 ? 0 : 1)] = 255;
        data[i * 4 + 3] = 255;
      }
      const jpeg = encode({ width: 160, height: 160, data }, 100);
      mockResize
        .mockResolvedValueOnce({ uri: 'preview.jpg' })
        .mockResolvedValueOnce({ uri: 'broken.jpg' });
      mockBytes
        .mockResolvedValueOnce(new Uint8Array(jpeg.data))
        .mockResolvedValueOnce(new Uint8Array([0, 1, 2]));
      const { luma } = await sampleSurface('original.jpg');
      expect(mockResize).toHaveBeenCalledWith(
        'original.jpg',
        [{ resize: { width: 160, height: 160 } }],
        { format: 'jpeg', compress: 1 }
      );
      expect(luma).toHaveLength(160 * 160);
      expect(
        luma.every((v, i) => Math.abs(v - (i < 160 * 80 ? 76 : 149)) <= 2)
      ).toBe(true);
      await expect(sampleSurface('original.jpg')).rejects.toThrow();
      expect(mockDelete.mock.calls).toEqual([['preview.jpg'], ['broken.jpg']]);
    });
  } finally {
    if (original) Object.defineProperty(globalThis, 'TextDecoder', original);
    else Reflect.deleteProperty(globalThis, 'TextDecoder');
  }
});
