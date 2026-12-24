'use client';

import React, { useState } from 'react';
import { HeroSection } from './HeroSection';
import { UploadSection } from './UploadSection';
import { AssessmentResults } from './AssessmentResults';
import { HowItWorksSection } from './HowItWorksSection';
import { FeaturesGrid } from './FeaturesGrid';
import { CTASection } from './CTASection';
import { fetchWithCSRF } from '@/lib/hooks/useCSRF';
import type { DemoReview } from './demo-review';
import { preparePhotos } from './demo-images';

export type UploadState =
  'idle' | 'uploading' | 'analyzing' | 'complete' | 'error';

export function TryMintAIClient() {
  const [uploadState, setUploadState] = useState<UploadState>('idle');
  const [uploadedImages, setUploadedImages] = useState<File[]>([]);
  const [assessmentResult, setAssessmentResult] = useState<DemoReview | null>(
    null
  );
  const [errorMessage, setErrorMessage] = useState('');
  const busy = React.useRef(false);

  const handleImagesSelected = (files: File[]) => {
    if (busy.current) return;
    setUploadedImages(files);
    setAssessmentResult(null);
    setErrorMessage('');
    setUploadState('idle');
  };

  const handleAnalyze = async () => {
    if (!uploadedImages.length || busy.current) return;
    busy.current = true;
    setErrorMessage('');
    setUploadState('uploading');
    let prepared = false;
    try {
      const imageUrls = await preparePhotos(uploadedImages);
      prepared = true;
      setUploadState('analyzing');
      const response = await fetchWithCSRF('/api/building-surveyor/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consent: true, imageUrls }),
        signal: AbortSignal.timeout(300_000),
      });
      if (!response.ok) {
        setErrorMessage(
          response.status === 429
            ? 'Too many checks. Wait a minute and retry.'
            : response.status === 413
              ? 'The photos are too large. Remove a photo and retry.'
              : 'Photo check unavailable. Retry or arrange a professional inspection.'
        );
        setUploadState('error');
        return;
      }
      const result = (await response.json()) as DemoReview;
      if (
        result?.decision !== 'escalate' ||
        result.diagnosisStatus !== 'not_established' ||
        !['urgent', 'retake', 'review'].includes(result.action) ||
        !Array.isArray(result.signs)
      ) {
        throw new Error('Unrecognised response');
      }
      setAssessmentResult(result);
      setUploadState('complete');
    } catch {
      setErrorMessage(
        prepared
          ? 'Photo check interrupted. Check your connection and retry.'
          : 'A photo could not be prepared. Remove it or try a smaller JPEG, PNG or WebP.'
      );
      setUploadState('error');
    } finally {
      busy.current = false;
    }
  };

  return (
    <div
      data-theme='mint-editorial'
      style={{
        background: 'var(--me-bg)',
        fontFamily: 'var(--me-font-body)',
        color: 'var(--me-ink)',
      }}
    >
      <HeroSection />

      <div className='max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16'>
        <UploadSection
          uploadState={uploadState}
          uploadedImages={uploadedImages}
          onImagesSelected={handleImagesSelected}
          onAnalyze={handleAnalyze}
          errorMessage={errorMessage}
        />

        {assessmentResult && (
          <AssessmentResults
            result={assessmentResult}
            reset={() => handleImagesSelected([])}
          />
        )}
      </div>

      <HowItWorksSection />
      <FeaturesGrid />
      <CTASection />
    </div>
  );
}
