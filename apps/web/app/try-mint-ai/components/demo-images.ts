export const DEMO_FORMATS = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_PHOTOS = 3;
export const MAX_REQUEST_BYTES = 4_100_000;
export const JPEG_PREFIX = 'data:image/jpeg;base64,';
export const MAX_EDGE = 1600;

export function selectPhotos(existing: File[], incoming: File[]) {
  const photos = [...existing];
  const errors = new Set<string>();
  for (const file of incoming) {
    if (
      !DEMO_FORMATS.includes(file.type.toLowerCase()) ||
      /\.hei[cf]$/i.test(file.name)
    ) {
      errors.add(
        'Unsupported photo skipped. Export HEIC or HEIF as JPEG first. PNG and WebP also work.'
      );
    } else if (!file.size || file.size > 10 * 1024 * 1024) {
      errors.add(
        'Empty or oversized photo skipped. Choose photos up to 10 MB each.'
      );
    } else if (photos.length >= MAX_PHOTOS) {
      errors.add(
        'Only three photos can be selected. Remove one to add another.'
      );
    } else {
      photos.push(file);
    }
  }
  return { photos, errors: [...errors] };
}

// Decode and re-encode one at a time. Canvas strips file metadata and
// adaptive quality keeps the entire JSON request under the hosting limit.
export async function preparePhotos(photos: File[]) {
  const urls: string[] = [];
  const budget = Math.floor((MAX_REQUEST_BYTES - 1024) / photos.length);
  for (const file of photos) {
    const img = new Image();
    img.src = URL.createObjectURL(file);
    try {
      await img.decode();
      const scale = Math.min(
        1,
        MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight)
      );
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Image processing unavailable');
      context.drawImage(img, 0, 0, canvas.width, canvas.height);
      let url = '';
      for (const quality of [0.9, 0.8, 0.7, 0.6]) {
        url = canvas.toDataURL('image/jpeg', quality);
        if (url.length <= budget) break;
      }
      if (url.length > budget || !url.startsWith(JPEG_PREFIX))
        throw new Error('Image too large');
      urls.push(url);
    } finally {
      URL.revokeObjectURL(img.src);
    }
  }
  return urls;
}
