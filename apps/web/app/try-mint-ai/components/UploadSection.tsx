'use client';

import React, { useCallback, useState } from 'react';
import {
  Upload,
  X,
  Image as ImageIcon,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import { MotionDiv } from '@/components/ui/MotionDiv';
import { selectPhotos, DEMO_FORMATS } from './demo-images';
import type { UploadState } from './TryMintAIClient';
import { LocalPhoto, WallScanner } from './WallScanner';

interface UploadSectionProps {
  uploadState: UploadState;
  uploadedImages: File[];
  onImagesSelected: (files: File[]) => void;
  onAnalyze: () => void;
  errorMessage: string;
}

const fadeIn = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

export function UploadSection({
  uploadState,
  uploadedImages,
  onImagesSelected,
  onAnalyze,
  errorMessage,
}: UploadSectionProps) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const busy = uploadState === 'analyzing' || uploadState === 'uploading';
  const [isDragging, setIsDragging] = useState(false);

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  // Declared BEFORE the useCallbacks that reference it so the React
  // Compiler linter (`react-hooks/immutability`) doesn't flag a temporal
  // dead zone read. The closure is identity-stable across renders so
  // handleDrop / handleFileInput stay memoizable on the dependency list.
  const processFiles = useCallback(
    (files: File[]) => {
      if (busy) return;
      const selection = selectPhotos(uploadedImages, files);
      setSkipped(selection.errors);
      if (selection.photos.length > uploadedImages.length)
        onImagesSelected(selection.photos);
    },
    [onImagesSelected, uploadedImages, busy]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);

      const files = Array.from(e.dataTransfer.files);
      processFiles(files);
    },
    [processFiles]
  );

  const handleFileInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files || []);
      e.currentTarget.value = '';
      processFiles(files);
    },
    [processFiles]
  );

  const removeImage = (index: number) => {
    const newImages = uploadedImages.filter((_, i) => i !== index);
    setSkipped([]);
    onImagesSelected(newImages);
  };

  return (
    <section
      id='upload-section'
      aria-labelledby='upload-heading'
      className='mb-16'
    >
      <MotionDiv
        variants={fadeIn}
        initial='hidden'
        whileInView='visible'
        viewport={{ once: true }}
        transition={{ duration: 0.5 }}
        className='p-4 sm:p-12'
        style={{
          background: 'var(--me-surface)',
          borderRadius: 'var(--me-radius-card)',
          boxShadow: 'var(--me-shadow-pop)',
          border: '1px solid var(--me-line)',
        }}
      >
        <h2
          id='upload-heading'
          className='text-3xl mb-6 text-center'
          style={{
            color: 'var(--me-ink)',
            fontFamily: 'var(--me-font-display)',
            fontWeight: 500,
            letterSpacing: '-0.02em',
          }}
        >
          Add property photos
        </h2>

        {uploadedImages.length < 3 &&
          (uploadState === 'idle' || uploadState === 'error') && (
            <WallScanner
              remaining={3 - uploadedImages.length}
              add={(frames) => processFiles(frames)}
            />
          )}

        {/* Drag and drop area */}
        <div
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`relative p-4 sm:p-12 transition-all duration-300 ${
            uploadState === 'analyzing' || uploadState === 'uploading'
              ? 'opacity-50 pointer-events-none'
              : ''
          }`}
          style={{
            border: `2px dashed ${
              isDragging ? 'var(--me-brand)' : 'var(--me-line)'
            }`,
            borderRadius: 'var(--me-radius-card)',
            background: isDragging ? 'var(--me-brand-soft)' : 'var(--me-bg-2)',
          }}
          role='group'
          aria-label='Upload property damage photos'
        >
          <input
            id='file-input'
            aria-label='Choose property damage photos'
            type='file'
            accept={DEMO_FORMATS.join(',')}
            disabled={busy}
            multiple
            onChange={handleFileInput}
            className='sr-only'
            aria-describedby='file-requirements'
          />

          <div className='text-center'>
            <Upload
              className='mx-auto h-16 w-16 mb-4'
              style={{
                color: isDragging ? 'var(--me-brand)' : 'var(--me-ink-3)',
              }}
              aria-hidden='true'
            />
            <p
              className='text-lg font-medium mb-2'
              style={{ color: 'var(--me-ink)' }}
            >
              {isDragging ? 'Drop files here' : 'Drag and drop files here'}
            </p>
            <p className='mb-4' style={{ color: 'var(--me-ink-2)' }}>
              or
            </p>
            <button
              type='button'
              disabled={busy}
              onClick={() => document.getElementById('file-input')?.click()}
              className='inline-flex items-center gap-2 px-6 py-3 font-semibold focus:outline-none focus:ring-2 focus:ring-offset-2 transition-colors'
              style={{
                background: 'var(--me-brand)',
                color: 'var(--me-on-brand)',
                borderRadius: 'var(--me-radius-btn)',
              }}
            >
              <ImageIcon className='w-5 h-5' aria-hidden='true' />
              Browse Files
            </button>
          </div>

          <p
            id='file-requirements'
            className='text-sm text-center mt-6'
            style={{ color: 'var(--me-ink-3)' }}
          >
            Choose 1–3 JPEG, PNG or WebP photos up to 10 MB each. Export HEIC as
            JPEG first.
          </p>
        </div>

        {skipped.length > 0 && (
          <p role='alert' className='mt-4'>
            {skipped.join(' ')}
          </p>
        )}
        {/* Image previews */}
        {uploadedImages.length > 0 && (
          <div className='mt-8'>
            <h3
              className='text-lg font-semibold mb-4'
              style={{ color: 'var(--me-ink)' }}
            >
              Selected Images ({uploadedImages.length}/3)
            </h3>
            <div className='grid grid-cols-1 sm:grid-cols-3 gap-4'>
              {uploadedImages.map((file, index) => (
                <div key={index} className='relative group'>
                  <LocalPhoto
                    file={file}
                    alt={`Preview ${index + 1} of ${uploadedImages.length}`}
                    className='w-full h-48 object-cover rounded-xl border-2 border-[var(--me-line)]'
                  />
                  <button
                    type='button'
                    disabled={busy}
                    onClick={() => removeImage(index)}
                    className='absolute top-2 right-2 p-2 rounded-full focus:outline-none focus:ring-2'
                    style={{
                      background: 'var(--me-err-fg)',
                      color: 'var(--me-on-brand)',
                    }}
                    aria-label={`Remove image ${index + 1}`}
                  >
                    <X className='w-4 h-4' aria-hidden='true' />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Progress indicator */}
        {(uploadState === 'uploading' || uploadState === 'analyzing') && (
          <div className='mt-8' role='status' aria-live='polite'>
            <div
              className='flex items-center justify-center gap-3'
              style={{ color: 'var(--me-brand-2)' }}
            >
              <Loader2 className='w-6 h-6 animate-spin' aria-hidden='true' />
              <span className='text-lg font-medium'>
                {uploadState === 'uploading'
                  ? 'Preparing photos on this device…'
                  : 'Sending photos and checking with AI…'}
              </span>
            </div>
            <div
              className='mt-4 rounded-full h-2 overflow-hidden'
              style={{ background: 'var(--me-bg-3)' }}
            >
              <div
                className='h-full animate-pulse'
                style={{
                  width: uploadState === 'uploading' ? '40%' : '80%',
                  background:
                    'linear-gradient(170deg, var(--me-brand-2) 0%, var(--me-brand) 100%)',
                }}
              />
            </div>
          </div>
        )}

        {/* Error message */}
        {errorMessage && (
          <div
            className='mt-6 p-4'
            style={{
              background: 'var(--me-err-bg)',
              border: '1px solid var(--me-err-fg)',
              borderRadius: 'var(--me-radius-input)',
            }}
            role='alert'
            aria-live='assertive'
          >
            <p className='font-medium' style={{ color: 'var(--me-err-fg)' }}>
              {errorMessage}
            </p>
          </div>
        )}

        {/* Analyze button */}
        {uploadedImages.length > 0 &&
          (uploadState === 'idle' || uploadState === 'error') && (
            <div className='mt-8 flex flex-col items-center gap-4'>
              <p id='send-disclosure' className='max-w-2xl'>
                By choosing Send for analysis you allow Mintenance to share
                these photos with its AI providers, including OpenAI, for a
                visual check. Processing may take place outside the UK. This
                demo does not add a report to your account. Providers may keep
                service and security logs. Remove faces, addresses and
                documents. You can remove all photos or leave without sending
                them. Read about{' '}
                <a href='/privacy#photo-analysis' className='underline'>
                  retention and your rights
                </a>
                .
              </p>
              <button
                type='button'
                aria-describedby='send-disclosure'
                onClick={onAnalyze}
                className='inline-flex items-center gap-2 px-8 py-4 font-semibold text-lg transform hover:-translate-y-0.5 transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-offset-2'
                style={{
                  background:
                    'linear-gradient(170deg, var(--me-brand-2) 0%, var(--me-brand) 100%)',
                  color: 'var(--me-on-brand)',
                  borderRadius: 'var(--me-radius-card)',
                  boxShadow: 'var(--me-shadow-pop)',
                }}
              >
                <CheckCircle2 className='w-6 h-6' aria-hidden='true' />
                {uploadState === 'error'
                  ? 'Retry sending for analysis'
                  : 'Send for analysis'}
              </button>
            </div>
          )}

        {/* Example images link */}
        <div className='mt-6 text-center'>
          <a
            href='#how-it-works'
            className='font-medium underline focus:outline-none focus:ring-2 rounded'
            style={{ color: 'var(--me-brand)' }}
          >
            See example photos
          </a>
        </div>
      </MotionDiv>
    </section>
  );
}
