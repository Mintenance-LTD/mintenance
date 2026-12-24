'use client';

import React from 'react';
import {
  Zap,
  TrendingUp,
  ShieldCheck,
  Layers,
  Gauge,
  RefreshCcw,
} from 'lucide-react';
import { MotionDiv } from '@/components/ui/MotionDiv';

const fadeIn = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

const staggerContainer = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.1 },
  },
};

export function FeaturesGrid() {
  const features = [
    {
      icon: Zap,
      title: 'Photo check',
      description:
        'Check whether your photos give enough detail for a discussion about repairs.',
    },
    {
      icon: TrendingUp,
      title: 'Preparing for a quote',
      description:
        'Take a wider view and a close-up to share with a contractor when you ask for a quote.',
    },
    {
      icon: ShieldCheck,
      title: 'Professional review',
      description:
        'Arrange an inspection with a qualified professional before deciding on any work.',
    },
    {
      icon: Layers,
      title: 'Multiple views',
      description:
        'Select up to three photos of the same area, from safe positions.',
    },
    {
      icon: Gauge,
      title: 'Limits of photos',
      description:
        'A visual check can miss problems and cannot confirm that a property is safe.',
    },
    {
      icon: RefreshCcw,
      title: 'Your choice',
      description:
        'Review the selected photos on your device and remove anything you do not want to send.',
    },
  ];

  return (
    <section
      aria-labelledby='features-heading'
      className='py-16 sm:py-24'
      style={{ background: 'var(--me-bg-2)' }}
    >
      <div className='max-w-7xl mx-auto px-4 sm:px-6 lg:px-8'>
        <MotionDiv
          variants={fadeIn}
          initial='hidden'
          whileInView='visible'
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className='text-center mb-16'
        >
          <h2
            id='features-heading'
            className='text-3xl sm:text-4xl mb-4'
            style={{
              color: 'var(--me-ink)',
              fontFamily: 'var(--me-font-display)',
              fontWeight: 500,
              letterSpacing: '-0.02em',
            }}
          >
            Getting the most from your photos
          </h2>
          <p
            className='text-xl max-w-3xl mx-auto'
            style={{ color: 'var(--me-ink-2)' }}
          >
            Prepare for a conversation with a qualified professional.
          </p>
        </MotionDiv>

        <MotionDiv
          variants={staggerContainer}
          initial='hidden'
          whileInView='visible'
          viewport={{ once: true }}
          className='grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8'
        >
          {features.map((feature, index) => {
            const Icon = feature.icon;
            return (
              <MotionDiv key={index} variants={fadeIn} className='group'>
                <div
                  className='p-8 transition-all duration-300 transform hover:-translate-y-1 h-full'
                  style={{
                    background: 'var(--me-surface)',
                    borderRadius: 'var(--me-radius-card)',
                    boxShadow: 'var(--me-shadow-card)',
                    border: '1px solid var(--me-line)',
                  }}
                >
                  {/* Icon */}
                  <div className='mb-6'>
                    <div
                      className='inline-flex items-center justify-center w-16 h-16 transform group-hover:scale-110 transition-transform duration-300'
                      style={{
                        borderRadius: 'var(--me-radius-input)',
                        background: 'var(--me-brand-soft)',
                      }}
                    >
                      <Icon
                        className='w-8 h-8'
                        style={{ color: 'var(--me-brand)' }}
                        aria-hidden='true'
                      />
                    </div>
                  </div>

                  {/* Content */}
                  <h3
                    className='text-xl mb-3'
                    style={{
                      color: 'var(--me-ink)',
                      fontFamily: 'var(--me-font-display)',
                      fontWeight: 500,
                      letterSpacing: '-0.01em',
                    }}
                  >
                    {feature.title}
                  </h3>
                  <p
                    className='leading-relaxed'
                    style={{ color: 'var(--me-ink-2)' }}
                  >
                    {feature.description}
                  </p>
                </div>
              </MotionDiv>
            );
          })}
        </MotionDiv>
      </div>
    </section>
  );
}
