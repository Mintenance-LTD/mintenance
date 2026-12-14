import { useEffect, useState, useRef } from 'react';

/** Fetch fresh, authorised media only on request. Never persist file locations. */
export function RestoreCheckedPhotos({
  id,
  addFiles,
}: {
  id: string;
  addFiles: (files: File[]) => boolean;
}) {
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => pending.current?.abort(), []);
  async function restore() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch(
        '/api/assessments/' + encodeURIComponent(id) + '/activity',
        { signal: controller.signal, cache: 'no-store' }
      );
      if (!response.ok) throw new Error();
      const { images } = await response.json();
      if (!Array.isArray(images) || images.length < 1 || images.length > 10)
        throw new Error();
      const files = await Promise.all(
        images.map(async ({ url }, index) => {
          if (typeof url !== 'string' || !url.startsWith('https://'))
            throw new Error();
          const photo = await fetch(url, {
            signal: controller.signal,
            referrerPolicy: 'no-referrer',
            credentials: 'omit',
            cache: 'no-store',
          });
          if (!photo.ok) throw new Error();
          const blob = await photo.blob();
          const extension = (
            {
              'image/jpeg': 'jpg',
              'image/png': 'png',
              'image/webp': 'webp',
            } as Record<string, string>
          )[blob.type];
          if (!extension || !blob.size) throw new Error();
          return new File([blob], 'checked-' + (index + 1) + '.' + extension, {
            type: blob.type,
          });
        })
      );
      if (!controller.signal.aborted && !addFiles(files)) setFailed(true);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <div className='mb-4 rounded-xl bg-emerald-50 p-4 text-sm'>
      <button
        type='button'
        disabled={busy}
        onClick={restore}
        className='min-h-11 font-semibold underline'
      >
        {busy ? 'Loading photos…' : 'Restore photos from your last check'}
      </button>
      <p role='status'>
        {failed
          ? 'Could not restore all photos. Select them again or retry.'
          : 'Review the photos before sharing them with contractors.'}
      </p>
    </div>
  );
}
