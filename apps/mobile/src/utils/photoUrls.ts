/**
 * Normalize a heterogeneous list of photo-shaped values into a flat
 * `string[]` of URLs.
 *
 * Different API routes + Supabase responses come back with the URL on
 * different keys: the create/list routes return camelCase
 * (`photoUrls`), the legacy direct-DB reads returned `file_url` /
 * `photo_url` / `image_url`, and Supabase Storage signed-URL helpers
 * return `signedUrl` / `publicUrl` (or snake_case `public_url`).
 * Audit follow-up (2026-04-29): added the signed/public variants
 * after spotting `JobCRUDService.formatJob`'s private normalizer
 * accepting them while this shared helper did not — some gallery /
 * detail-screen code paths were silently dropping signed URLs.
 *
 * Whitespace, duplicate URLs and web-only fallback images
 * are filtered out so a malformed row doesn't render a broken
 * `<Image source={{ uri: '' }} />`.
 */
type PhotoLike =
  | string
  | {
      url?: unknown;
      uri?: unknown;
      file_url?: unknown;
      photo_url?: unknown;
      image_url?: unknown;
      signedUrl?: unknown;
      publicUrl?: unknown;
      public_url?: unknown;
    };

export function normalizePhotoUrls(input: unknown): string[] {
  if (!Array.isArray(input)) return [];

  const urls = input
    .map((item: PhotoLike) => {
      if (typeof item === 'string') return item;
      if (!item || typeof item !== 'object') return null;
      const candidate =
        item.url ??
        item.uri ??
        item.file_url ??
        item.photo_url ??
        item.image_url ??
        item.signedUrl ??
        item.publicUrl ??
        item.public_url;
      return typeof candidate === 'string' ? candidate : null;
    })
    .map((url) => url?.trim() ?? '')
    .filter(
      (url) =>
        url &&
        !/^(?:https?:\/\/[^/]+)?\/?placeholder-property\.svg(?:[?#]|$)/i.test(
          url
        )
    );
  return [...new Set(urls)];
}

/** Prefer the first nonempty image field; legacy photos: [] must not hide images. */
export function firstPhotoUrls(...sources: unknown[]): string[] {
  for (const source of sources) {
    const urls = normalizePhotoUrls(source);
    if (urls.length) return urls;
  }
  return [];
}
