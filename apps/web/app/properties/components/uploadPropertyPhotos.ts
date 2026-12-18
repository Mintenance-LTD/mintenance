// Keep each multipart request small, even when several photos are selected.
export async function uploadPropertyPhotos(
  files: File[],
  headers: Record<string, string>
) {
  const urls: string[] = [];
  for (const [index, file] of files.entries()) {
    const body = new FormData();
    body.append('photos', file);
    const response = await fetch('/api/properties/upload-photos', {
      method: 'POST',
      headers,
      body,
    });
    const result = await response.json().catch(() => null);
    if (
      !response.ok ||
      typeof result?.urls?.[0] !== 'string' ||
      !result.urls[0]
    )
      throw new Error(
        'Photo ' +
          (index + 1) +
          ' could not be uploaded. Replace it or remove it and try again.'
      );
    urls.push(result.urls[0]);
  }
  return urls;
}
