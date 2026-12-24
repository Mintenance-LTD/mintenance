import { NextResponse } from 'next/server';
import { z } from 'zod';
import sharp from 'sharp';
import { InsufficientEvidenceError } from '@mintenance/shared';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { PhotoRecaptureError } from '@/lib/services/building-surveyor/recapture-guidance';
import { publicReview, retake } from '@/app/try-mint-ai/components/demo-review';
import {
  MAX_PHOTOS,
  MAX_EDGE,
  MAX_REQUEST_BYTES,
  JPEG_PREFIX,
} from '@/app/try-mint-ai/components/demo-images';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const demoRequestSchema = z
  .object({
    consent: z.literal(true),
    imageUrls: z
      .array(z.string().startsWith(JPEG_PREFIX))
      .min(1)
      .max(MAX_PHOTOS),
  })
  .strict();

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

async function cleanPhoto(url: string) {
  const encoded = url.slice(JPEG_PREFIX.length);
  const bytes = Buffer.from(encoded, 'base64');
  if (
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes[2] !== 0xff ||
    bytes.toString('base64') !== encoded
  ) {
    throw new Error('Invalid JPEG');
  }
  const jpeg = await sharp(bytes, {
    limitInputPixels: MAX_EDGE * MAX_EDGE,
    failOn: 'warning',
  })
    .autoOrient()
    .resize({
      width: MAX_EDGE,
      height: MAX_EDGE,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .jpeg({ quality: 91 })
    .toBuffer();
  return JPEG_PREFIX + jpeg.toString('base64');
}

export const POST = withApiHandler(
  { auth: false, rateLimit: { maxRequests: 3, windowMs: 60_000 } },
  async (request) => {
    const tooLarge = () =>
      reply({ error: 'Choose fewer or smaller photos.' }, 413);
    if (Number(request.headers.get('content-length')) > MAX_REQUEST_BYTES)
      return tooLarge();
    const raw = await request.text();
    if (Buffer.byteLength(raw) > MAX_REQUEST_BYTES) return tooLarge();
    const images: string[] = [];
    try {
      const { imageUrls } = demoRequestSchema.parse(JSON.parse(raw));
      for (const image of imageUrls) images.push(await cleanPhoto(image));
    } catch {
      return reply(
        {
          error:
            'Preview the photos and choose Send for analysis to send up to three JPEG images.',
        },
        400
      );
    }
    try {
      const { BuildingSurveyorService } =
        await import('@/lib/services/building-surveyor');
      // No placeholder, guest assessment record, feedback ID or arbitrary remote URL.
      const result = await BuildingSurveyorService.assessDamage(images, {
        propertyType: 'residential',
        location: 'UK',
      });
      return reply(publicReview(result));
    } catch (error) {
      if (error instanceof InsufficientEvidenceError) {
        return reply(
          retake(
            error instanceof PhotoRecaptureError
              ? error.captureIssue.photoIndex
              : undefined
          )
        );
      }
      return reply(
        {
          error:
            'Photo check unavailable. Try again or arrange a professional inspection.',
        },
        503
      );
    }
  }
);
