'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

/* ==========================================
   IMAGE LIGHTBOX COMPONENT
   ========================================== */

interface ImageLightboxProps {
  images: string[];
  currentIndex: number;
  onClose: () => void;
  onNavigate: (index: number) => void;
}

export function ImageLightbox({
  images,
  currentIndex,
  onClose,
  onNavigate,
}: ImageLightboxProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    const opener = document.activeElement;
    const overflow = document.body.style.overflow;
    node.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      node.close();
      document.body.style.overflow = overflow;
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);
  const handlePrevious = () => {
    onNavigate(currentIndex > 0 ? currentIndex - 1 : images.length - 1);
  };

  const handleNext = () => {
    onNavigate(currentIndex < images.length - 1 ? currentIndex + 1 : 0);
  };

  return (
    <dialog
      ref={dialog}
      aria-label='Job photos'
      onCancel={onClose}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          if (e.key === 'ArrowLeft') handlePrevious();
          else handleNext();
        }
      }}
      className='fixed inset-0 m-0 h-full w-full max-h-none max-w-none border-0 p-0 bg-black/95 backdrop:bg-black'
    >
      {/* Close Button */}
      <button
        type='button'
        aria-label='Close photos'
        onClick={onClose}
        className='absolute top-4 right-4 w-12 h-12 bg-black/70 hover:bg-black/90 rounded-full flex items-center justify-center text-white transition-colors z-10'
      >
        <X className='w-6 h-6' />
      </button>

      {/* Image */}
      <div className='relative w-full h-full flex items-center justify-center p-4'>
        {failed === images[currentIndex] ? (
          <p role='status' className='text-white'>
            Photo unavailable
          </p>
        ) : (
          <Image
            key={images[currentIndex]}
            onError={() => setFailed(images[currentIndex])}
            src={images[currentIndex]}
            alt={`Photo ${currentIndex + 1}`}
            fill
            className='object-contain'
            sizes='100vw'
            priority
          />
        )}
      </div>

      {/* Navigation */}
      {images.length > 1 && (
        <>
          <button
            type='button'
            aria-label='Previous photo'
            onClick={handlePrevious}
            className='absolute left-4 top-1/2 -translate-y-1/2 w-12 h-12 bg-black/70 hover:bg-black/90 rounded-full flex items-center justify-center text-white transition-colors'
          >
            <ChevronLeft className='w-6 h-6' />
          </button>
          <button
            type='button'
            aria-label='Next photo'
            onClick={handleNext}
            className='absolute right-4 top-1/2 -translate-y-1/2 w-12 h-12 bg-black/70 hover:bg-black/90 rounded-full flex items-center justify-center text-white transition-colors'
          >
            <ChevronRight className='w-6 h-6' />
          </button>
        </>
      )}

      {/* Counter */}
      <div
        aria-live='polite'
        className='absolute bottom-4 left-1/2 -translate-x-1/2 px-4 py-2 bg-white/10 backdrop-blur-sm rounded-full text-white text-sm font-semibold'
      >
        {currentIndex + 1} / {images.length}
      </div>
    </dialog>
  );
}
