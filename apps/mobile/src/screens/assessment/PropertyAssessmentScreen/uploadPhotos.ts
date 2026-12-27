import { uploadAssessmentPhotos } from '../../../services/assessmentPhotos';

/** The property wizard always anchors uploads to an owned assessment. */
export function uploadPhotosToStorage(
  photos: string[],
  assessmentDbId: string
) {
  if (!assessmentDbId.trim()) throw new Error('An assessment is required.');
  return uploadAssessmentPhotos(photos, assessmentDbId);
}
