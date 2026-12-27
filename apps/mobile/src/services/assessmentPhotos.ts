import { useEffect, useState } from 'react';
import { Image } from 'react-native';
import { currentLease } from './offline/outboxSession';
import { mobileApiClient } from '../utils/mobileApiClient';

type AssessmentAvailability = {
  photoChecksEnabled: boolean;
  walkthroughEnabled?: boolean;
};

export async function assessmentAvailability() {
  const availability = await mobileApiClient.get<AssessmentAvailability>(
    '/api/assessments/availability',
    { timeout: 10_000 }
  );
  if (typeof availability?.photoChecksEnabled !== 'boolean')
    throw new Error('Photo check availability could not be verified.');
  return {
    photoChecksEnabled: availability.photoChecksEnabled,
    walkthroughEnabled:
      availability.walkthroughEnabled ?? availability.photoChecksEnabled,
  };
}

// Optimistic UI hint only. The send action checks again before uploading.
export async function photoChecksEnabled() {
  return (await assessmentAvailability()).photoChecksEnabled;
}

export function useAssessmentAvailability() {
  const [enabled, setEnabled] = useState<AssessmentAvailability>();
  useEffect(() => {
    let current = true;
    void assessmentAvailability()
      .then((value) => {
        if (current) setEnabled(value);
      })
      .catch(() => {
        /* Keep photo-only work available when offline. */
      });
    return () => {
      current = false;
    };
  }, []);
  return enabled;
}

export function usePhotoChecksEnabled() {
  return useAssessmentAvailability()?.photoChecksEnabled;
}

export class PhotoCheckDisabled extends Error {}
export class PhotoPreparationError extends Error {}
export class PhotoUploadError extends Error {}

const UPLOAD_TIMEOUT_MS = 60_000;

// Re-encode locally instead of forwarding the original with camera metadata.
// Keep aspect ratio, avoid upscaling and remove only the new cache files.
async function preparePhoto(uri: string) {
  const { manipulateAsync, SaveFormat } =
    await import('expo-image-manipulator');
  const { width, height } = await Image.getSize(uri);
  if (!width || !height) throw new Error('Unreadable photo');
  const resize =
    width > height
      ? { width: Math.min(width, 1600) }
      : { height: Math.min(height, 1600) };
  const output = await manipulateAsync(uri, [{ resize }], {
    format: SaveFormat.JPEG,
    compress: 0.8,
  });
  if (!output?.uri || output.uri === uri)
    throw new Error('Photo could not be prepared');
  return output.uri;
}

// One bounded JPEG per request, including HEIC and content:// inputs. Native
// streams the multipart bytes. Never attach a partial set or send it for AI.
export async function uploadAssessmentPhotos(
  uris: string[],
  assessmentId?: string
): Promise<string[]> {
  const lease = currentLease();
  const { removeTemporary } = await import('./walkthrough/sampleSurface');
  const urls: string[] = [];
  for (const [index, uri] of uris.entries()) {
    let cleaned: string;
    try {
      cleaned = await preparePhoto(uri);
    } catch {
      throw new PhotoPreparationError('Could not read the selected photo.');
    }
    try {
      const form = new FormData();
      form.append('photos', {
        uri: cleaned,
        name: `repair-${index}.jpg`,
        type: 'image/jpeg',
      } as unknown as Blob);
      if (assessmentId) form.append('assessmentId', assessmentId);

      if (currentLease() !== lease) throw new Error('Your sign-in changed.');
      const uploaded = await mobileApiClient.postFormData<{
        urls: string[];
        skipped?: number[];
      }>('/api/assessments/photo-upload', form, UPLOAD_TIMEOUT_MS);
      if (currentLease() !== lease) throw new Error('Your sign-in changed.');
      const url = uploaded?.urls?.[0];
      if (
        !Array.isArray(uploaded?.urls) ||
        uploaded.urls.length !== 1 ||
        uploaded.skipped?.length ||
        typeof url !== 'string' ||
        !url.startsWith('https://')
      ) {
        throw new PhotoUploadError('Incomplete photo upload.');
      }
      urls.push(url);
    } catch (error) {
      // Preserve user-actionable client, permission and rate-limit errors.
      if (
        error &&
        typeof error === 'object' &&
        'statusCode' in error &&
        typeof error.statusCode === 'number' &&
        error.statusCode >= 500
      )
        throw new PhotoUploadError('Photo storage unavailable.');
      throw error;
    } finally {
      removeTemporary(cleaned);
    }
  }
  return urls;
}
