'use client';

/* eslint-disable @next/next/no-img-element */

import { PropertyPhotoPicker } from '../components/PropertyPhotoPicker';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Building,
  Building2,
  Home as HomeIcon,
  ClipboardList,
  X,
} from 'lucide-react';
import { HomeownerPageWrapper } from '@/app/dashboard/components/HomeownerPageWrapper';

export interface AddPropertyFormData {
  name: string;
  propertyType: string;
  address: string;
  city: string;
  postcode: string;
  bedrooms: string;
  bathrooms: string;
  squareFeet: string;
  images: File[];
}

const PROPERTY_TYPES = [
  { value: 'house', label: 'House', Icon: HomeIcon },
  { value: 'apartment', label: 'Apartment', Icon: Building2 },
  { value: 'condo', label: 'Condo', Icon: Building },
  { value: 'townhouse', label: 'Townhouse', Icon: HomeIcon },
] as const;

interface Props {
  mapPin?: React.ReactNode;
  formData: AddPropertyFormData;
  imagePreviews: string[];
  isSubmitting: boolean;
  onInputChange: (field: keyof AddPropertyFormData, value: string) => void;
  onImageUpload: (files: File[]) => void;
  onRemoveImage: (index: number) => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function MintEditorialAddProperty({
  mapPin,
  formData,
  imagePreviews,
  isSubmitting,
  onInputChange,
  onImageUpload,
  onRemoveImage,
  onSubmit,
}: Props) {
  const router = useRouter();

  return (
    <HomeownerPageWrapper>
      <Link
        href='/properties'
        className='btn btn-ghost btn-sm'
        style={{ marginBottom: 14 }}
      >
        <ArrowLeft size={14} strokeWidth={1.75} /> Back to properties
      </Link>

      <div className='between' style={{ marginBottom: 22, gap: 16 }}>
        <div className='col' style={{ gap: 4 }}>
          <h1 className='t-h1'>
            Add a <em>property</em>
          </h1>
          <p className='t-body'>
            Start with a name and street address. You can add photos and room
            details later.
          </p>
        </div>
      </div>

      <form
        onSubmit={onSubmit}
        className='grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]'
      >
        {/* ───────── Left column: form ───────── */}
        <div className='col min-w-0' style={{ gap: 18 }}>
          {/* Name */}
          <div className='card card-pad'>
            <label
              htmlFor='property-name'
              className='t-eyebrow'
              style={{ marginBottom: 8 }}
            >
              Property name (required)
            </label>
            <input
              type='text'
              required
              className='field'
              id='property-name'
              maxLength={255}
              placeholder='e.g. 12 Albion Road'
              value={formData.name}
              onChange={(e) => onInputChange('name', e.target.value)}
              style={{ width: '100%' }}
            />
          </div>

          {/* Type picker */}
          <div className='card card-pad'>
            <label className='t-eyebrow' style={{ marginBottom: 10 }}>
              Property type
            </label>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns:
                  'repeat(auto-fit, minmax(min(100%, 108px),1fr))',
                gap: 10,
              }}
            >
              {PROPERTY_TYPES.map((t) => {
                const selected = formData.propertyType === t.value;
                return (
                  <button
                    key={t.value}
                    aria-pressed={selected}
                    type='button'
                    onClick={() => onInputChange('propertyType', t.value)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 8,
                      padding: '16px 8px',
                      borderRadius: 12,
                      border: selected
                        ? '2px solid var(--me-brand)'
                        : '1px solid var(--me-line)',
                      background: selected
                        ? 'var(--me-brand-soft)'
                        : 'var(--me-surface)',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                      color: selected ? 'var(--me-brand)' : 'var(--me-ink-2)',
                    }}
                  >
                    <t.Icon size={24} strokeWidth={1.5} />
                    <span style={{ fontSize: 12, fontWeight: 600 }}>
                      {t.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Address */}
          <div className='card card-pad'>
            <label htmlFor='street' className='t-eyebrow'>
              Street address (required)
            </label>
            <div className='col' style={{ gap: 10 }}>
              <input
                type='text'
                required
                className='field'
                id='street'
                autoComplete='street-address'
                maxLength={500}
                placeholder='Street address'
                value={formData.address}
                onChange={(e) => onInputChange('address', e.target.value)}
              />
              <div className='grid gap-3 sm:grid-cols-2'>
                <label className='col min-w-0'>
                  <span className='t-meta'>City or town</span>
                  <input
                    autoComplete='address-level2'
                    className='field w-full min-w-0'
                    maxLength={100}
                    value={formData.city}
                    onChange={(e) => onInputChange('city', e.target.value)}
                  />
                </label>
                <label className='col min-w-0'>
                  <span className='t-meta'>Postcode</span>
                  <input
                    autoComplete='postal-code'
                    className='field w-full min-w-0'
                    maxLength={20}
                    value={formData.postcode}
                    onChange={(e) => onInputChange('postcode', e.target.value)}
                  />
                </label>
              </div>
            </div>
            {mapPin}
          </div>

          {/* Details — bedrooms/bathrooms/sq ft */}
          <div className='card card-pad'>
            <label className='t-eyebrow' style={{ marginBottom: 10 }}>
              The basics
            </label>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns:
                  'repeat(auto-fit, minmax(min(100%,115px),1fr))',
                gap: 12,
              }}
            >
              <label className='col' style={{ gap: 4 }}>
                <span className='t-meta'>Bedrooms</span>
                <input
                  type='number'
                  min='0'
                  className='field'
                  placeholder='0'
                  value={formData.bedrooms}
                  onChange={(e) => onInputChange('bedrooms', e.target.value)}
                />
              </label>
              <label className='col' style={{ gap: 4 }}>
                <span className='t-meta'>Bathrooms</span>
                <input
                  type='number'
                  min='0'
                  step='1'
                  className='field'
                  placeholder='0'
                  value={formData.bathrooms}
                  onChange={(e) => onInputChange('bathrooms', e.target.value)}
                />
              </label>
              <label className='col' style={{ gap: 4 }}>
                <span className='t-meta'>Floor area (sq ft)</span>
                <input
                  type='number'
                  min='1'
                  max='100000'
                  className='field'
                  placeholder='0'
                  value={formData.squareFeet}
                  onChange={(e) => onInputChange('squareFeet', e.target.value)}
                />
              </label>
            </div>
          </div>

          {/* Photos */}
          <div className='card card-pad'>
            <label className='t-eyebrow' style={{ marginBottom: 10 }}>
              Photos
            </label>
            <PropertyPhotoPicker
              onFiles={onImageUpload}
              count={imagePreviews.length}
              disabled={isSubmitting}
            />
            {imagePreviews.length > 0 ? (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                  gap: 10,
                  marginTop: 14,
                }}
              >
                {imagePreviews.map((preview, index) => (
                  <div
                    key={index}
                    style={{
                      position: 'relative',
                      aspectRatio: '1 / 1',
                      borderRadius: 10,
                      overflow: 'hidden',
                      border: '1px solid var(--me-line)',
                    }}
                  >
                    <img
                      src={preview}
                      alt={`Photo ${index + 1}`}
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                      }}
                    />
                    <button
                      type='button'
                      onClick={() => onRemoveImage(index)}
                      aria-label={`Remove photo ${index + 1}`}
                      style={{
                        position: 'absolute',
                        top: 6,
                        right: 6,
                        width: 24,
                        height: 24,
                        borderRadius: '50%',
                        background: 'var(--me-surface)',
                        border: '1px solid var(--me-line)',
                        display: 'grid',
                        placeItems: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <X size={12} strokeWidth={1.75} />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {/* Submit row */}
          <div className='between' style={{ marginTop: 4 }}>
            <button
              type='button'
              className='btn btn-ghost'
              onClick={() => router.push('/properties')}
            >
              Cancel
            </button>
            <button
              type='submit'
              className='btn btn-primary'
              disabled={
                isSubmitting ||
                !formData.name.trim() ||
                !formData.address.trim()
              }
            >
              {isSubmitting ? 'Saving…' : 'Save property'}
            </button>
          </div>
        </div>

        <aside className='min-w-0 space-y-4 xl:sticky xl:top-24'>
          <section className='card overflow-hidden'>
            {imagePreviews[0] ? (
              <img
                src={imagePreviews[0]}
                alt='Property cover preview'
                className='h-44 w-full object-cover'
              />
            ) : (
              <div className='flex items-center gap-3 bg-emerald-50 px-5 py-6 text-teal-900'>
                <HomeIcon size={24} />
                <strong>Property preview</strong>
              </div>
            )}
            <div className='card-pad break-words'>
              <h2 className='t-h3'>
                {formData.name.trim() || 'Your new property'}
              </h2>
              <p className='t-body'>
                {[formData.address, formData.city, formData.postcode]
                  .filter((v) => v.trim())
                  .join(', ') || 'Enter an address to preview it here.'}
              </p>
            </div>
          </section>
          <section className='card card-pad'>
            <h2 className='t-h4 flex items-center gap-2'>
              <ClipboardList size={18} /> After saving
            </h2>
            <p className='t-body mt-2'>
              Open this property to plan maintenance, keep documents together or
              add individual rooms.
            </p>
          </section>
        </aside>
      </form>
    </HomeownerPageWrapper>
  );
}
