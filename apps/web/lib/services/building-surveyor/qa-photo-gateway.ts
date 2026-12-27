import { getVercelOidcTokenSync } from '@vercel/oidc';
import { imageKindFromBytes } from '@/lib/api/image-signature';
import { buildOpenAIAssessmentRequest } from './generator/openai-request';
import { VISUAL_OBSERVATION_PROMPT } from './generator/visual-observation';

const STAGING_STORAGE = 'https://pzothyoipifjwnypzcuv.supabase.co';
const GATEWAY_URL = 'https://ai-gateway.vercel.sh/v1/chat/completions';
export const QA_PHOTO_MODEL = 'openai/gpt-4o-mini';

// Vercel Functions receive their short-lived identity in the request
// context. Use the SDK inside the request, never a caller-provided header
// or a credential cached at module scope.
function qaIdentity() {
  try {
    return getVercelOidcTokenSync().trim();
  } catch {
    return '';
  }
}

export function assessmentProvider(): 'qa-gateway' | 'openai' | 'disabled' {
  // A partially configured preview must not fall through to a different
  // account or to the full survey pipeline. Leave production routing alone.
  if (
    process.env.MINT_QA_AI_GATEWAY === 'true' &&
    process.env.VERCEL_ENV !== 'production'
  ) {
    return process.env.VERCEL_ENV === 'preview' &&
      process.env.MINTENANCE_QA_PREVIEW === 'true' &&
      process.env.NEXT_PUBLIC_SUPABASE_URL === STAGING_STORAGE &&
      process.env.MINT_OBSERVATION_GATE_ENABLED === 'true' &&
      Boolean(qaIdentity())
      ? 'qa-gateway'
      : 'disabled';
  }
  return process.env.OPENAI_API_KEY?.trim() ? 'openai' : 'disabled';
}

// The route has already verified the photo owner/assessment. Never pass a
// storage token, path, camera metadata or user-supplied text to the provider.
async function imageForObservation(signedUrl: string, signal: AbortSignal) {
  const url = new URL(signedUrl);
  if (
    url.origin !== STAGING_STORAGE ||
    url.username ||
    url.password ||
    url.hash ||
    !url.pathname.startsWith('/storage/v1/object/sign/assessment-photos/') ||
    !url.searchParams.get('token')
  ) {
    throw new Error('Invalid staging photo reference');
  }
  const image = await fetch(url, {
    signal,
    redirect: 'error',
    cache: 'no-store',
  });
  const maxBytes = 8 * 1024 * 1024;
  if (
    !image.ok ||
    !image.body ||
    Number(image.headers.get('content-length')) > maxBytes
  )
    throw new Error('Staging photo unavailable');
  const chunks: Buffer[] = [];
  let length = 0;
  const reader = image.body.getReader();
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        throw new Error('Staging photo too large');
      }
      chunks.push(Buffer.from(part.value));
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks, length);
  if (!imageKindFromBytes(bytes)) throw new Error('Invalid staging photo');
  const { default: sharp } = await import('sharp');
  const pixels = await sharp(bytes, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer();
  return 'data:image/jpeg;base64,' + pixels.toString('base64');
}

/** Fixed endpoint and narrow payload. This is not a general model proxy. */
export async function requestQaPhotoObservation(
  signedUrl: string,
  signal: AbortSignal
) {
  if (assessmentProvider() !== 'qa-gateway')
    throw new Error('QA photo checks are off');
  const image = await imageForObservation(signedUrl, signal);
  const oidc = qaIdentity();
  if (!oidc || assessmentProvider() !== 'qa-gateway')
    throw new Error('QA photo checks are off');
  const request = buildOpenAIAssessmentRequest(
    QA_PHOTO_MODEL,
    [
      { role: 'system', content: VISUAL_OBSERVATION_PROMPT },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Inspect the visible surface in this photo. Request better evidence if the image is unreadable. Return JSON only.',
          },
          { type: 'image_url', image_url: { url: image, detail: 'high' } },
        ],
      },
    ],
    1200
  );
  return fetch(GATEWAY_URL, {
    method: 'POST',
    signal,
    redirect: 'error',
    cache: 'no-store',
    headers: {
      Authorization: 'Bearer ' + oidc,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ...request,
      providerOptions: { gateway: { only: ['openai'] } },
    }),
  });
}
