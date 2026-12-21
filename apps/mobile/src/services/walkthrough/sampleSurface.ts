import { File } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { decode } from 'fast-png';
import { GRID } from '@mintenance/shared/wall-scan/frameSelection';

export function removeTemporary(uri: string) {
  try {
    new File(uri).delete();
  } catch {
    /* OS may have already cleared cache */
  }
}

// Decode only the bounded PNG produced by the native resizer. Original
// photographs and recording frames stay at their original aspect ratio.
export async function sampleSurface(
  uri: string,
  crop?: {
    originX: number;
    originY: number;
    width: number;
    height: number;
  }
) {
  const preview = await manipulateAsync(
    uri,
    [...(crop ? [{ crop }] : []), { resize: { width: GRID, height: GRID } }],
    { format: SaveFormat.PNG }
  );
  try {
    const image = decode(await new File(preview.uri).bytes());
    if (
      image.depth !== 8 ||
      image.width !== GRID ||
      image.height !== GRID ||
      image.channels < 3
    )
      throw new Error('Unsupported preview');
    const pixels = new Uint8Array(GRID * GRID);
    for (let i = 0, j = 0; i < pixels.length; i++, j += image.channels)
      pixels[i] =
        (77 * image.data[j]! +
          150 * image.data[j + 1]! +
          29 * image.data[j + 2]!) >>
        8;
    return { luma: pixels };
  } finally {
    removeTemporary(preview.uri);
  }
}

export function centralSquare(width: number, height: number) {
  if (![width, height].every((n) => Number.isSafeInteger(n) && n >= 160))
    throw new Error('Too little detail for a wall scan');
  const side = Math.min(width, height);
  return {
    originX: Math.floor((width - side) / 2),
    originY: Math.floor((height - side) / 2),
    width: side,
    height: side,
  };
}
