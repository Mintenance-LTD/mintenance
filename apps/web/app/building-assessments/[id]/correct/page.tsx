/**
 * Building Assessment Correction Page
 *
 * Allows users to correct YOLO detections for continuous learning
 */

'use client';

import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import { YOLOCorrectionPanel } from '@/components/building-surveyor/YOLOCorrectionPanel';
import type { RoboflowDetection } from '@/lib/services/building-surveyor/types';

export default function CorrectAssessmentPage() {
  const router = useRouter();
  const params = useParams();
  const assessmentId = params?.id as string;

  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [originalDetections, setOriginalDetections] = useState<
    RoboflowDetection[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadAssessmentData() {
      try {
        setLoading(true);
        setError(null);

        // Use the status endpoint, which is the canonical homeowner-facing
        // GET for building_assessments. It returns images alongside the
        // assessment record and enforces ownership.
        const response = await fetch(`/api/assessments/${assessmentId}/status`);
        if (!response.ok) {
          throw new Error('Failed to load assessment');
        }

        const data = await response.json();

        interface AssessmentImage {
          image_url: string | null;
          image_index?: number;
        }
        const images: AssessmentImage[] = data.images || [];
        const urls = images.map((img) => img.image_url);
        // The correction service uses array positions as photo indices.
        // Filtering out one missing photo would attach edits to the wrong one.
        if (
          !urls.every(
            (url): url is string => typeof url === 'string' && !!url.trim()
          )
        ) {
          throw new Error(
            'One or more photos could not be loaded. Reload this page to try again before making corrections.'
          );
        }
        setImageUrls(urls);

        const assessmentData = data.assessment?.data || {};
        const detections = assessmentData.evidence?.roboflowDetections || [];
        setOriginalDetections(detections);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to load assessment'
        );
      } finally {
        setLoading(false);
      }
    }

    if (assessmentId) {
      loadAssessmentData();
    }
  }, [assessmentId]);

  if (loading) {
    return (
      <div className='container mx-auto px-4 py-8'>
        <div className='max-w-2xl mx-auto text-center'>
          <p className='text-gray-600'>Loading assessment...</p>
        </div>
      </div>
    );
  }

  if (error || imageUrls.length === 0) {
    return (
      <div className='mx-auto max-w-2xl p-6'>
        <Link
          href={`/building-assessments/${assessmentId}`}
          className='inline-flex min-h-11 items-center font-semibold text-teal-800'
        >
          ← Back to assessment
        </Link>
        <h1 className='text-2xl font-bold text-gray-900 my-3'>
          Photos unavailable
        </h1>
        <p role='status' className='text-gray-700'>
          {error || 'This assessment has no photos to correct.'}
        </p>
        {error && (
          <button
            type='button'
            className='mt-5 rounded-xl bg-teal-800 px-4 py-3 text-white font-semibold'
            onClick={() => window.location.reload()}
          >
            Reload photos
          </button>
        )}
      </div>
    );
  }

  return (
    <div className='container mx-auto px-4 py-8'>
      <div className='max-w-6xl mx-auto'>
        <div className='mb-6'>
          <h1 className='text-2xl font-bold text-gray-900 mb-2'>
            Correct Detections
          </h1>
          <p className='text-gray-600'>
            Help improve the AI by correcting detection errors. Your corrections
            will be used to train better models.
          </p>
        </div>

        <YOLOCorrectionPanel
          assessmentId={assessmentId}
          imageUrls={imageUrls}
          originalDetections={originalDetections}
          onComplete={() => {
            router.push('/dashboard');
          }}
        />
      </div>
    </div>
  );
}
