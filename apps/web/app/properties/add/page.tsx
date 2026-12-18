'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Crown,
  Home,
  Lock,
  X,
  Building2,
  Building,
} from 'lucide-react';
import {
  PropertyLocationPin,
  type PropertyPin,
} from '../components/PropertyLocationPin';
import { PropertyPhotoPicker } from '../components/PropertyPhotoPicker';
import { uploadPropertyPhotos } from '../components/uploadPropertyPhotos';
import toast from 'react-hot-toast';
import { useFeatureAccess } from '@/hooks/useFeatureAccess';
import { useCSRF } from '@/lib/hooks/useCSRF';
import Image from 'next/image';
import Link from 'next/link';
import { MintEditorialAddProperty } from './MintEditorialAddProperty';

interface PropertyFormData {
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

export default function AddPropertyPage2025() {
  const router = useRouter();
  const {
    hasAccess: checkAccess,
    loading: featureLoading,
    tier,
  } = useFeatureAccess();
  const { getCsrfHeaders } = useCSRF();

  const [pin, setPin] = useState<PropertyPin | null>(null);
  const [formData, setFormData] = useState<PropertyFormData>({
    name: '',
    propertyType: 'house',
    address: '',
    city: '',
    postcode: '',
    bedrooms: '',
    bathrooms: '',
    squareFeet: '',
    images: [],
  });

  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Hydration-safe Mint Editorial detection — kept at the top of the
  // component above any early returns so the hook order stays stable
  // (same rules-of-hooks pattern we hit earlier on /jobs/create and
  // /messages). The feature-gate and submit handlers below DO have
  // early returns, so this MUST live above them.
  const [isMintEditorial, setIsMintEditorial] = useState(false);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    setIsMintEditorial(
      document.documentElement.dataset.theme === 'mint-editorial'
    );
  }, []);

  const propertyTypes = [
    { value: 'house', label: 'House', icon: <Home className='w-8 h-8' /> },
    {
      value: 'apartment',
      label: 'Apartment',
      icon: <Building2 className='w-8 h-8' />,
    },
    { value: 'condo', label: 'Condo', icon: <Building className='w-8 h-8' /> },
    {
      value: 'townhouse',
      label: 'Townhouse',
      icon: <Home className='w-8 h-8' />,
    },
  ];

  const handleInputChange = (field: keyof PropertyFormData, value: string) => {
    if (['address', 'city', 'postcode'].includes(field)) setPin(null);
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleImageUpload = (newFiles: File[]) => {
    const newPreviews = newFiles.map((file) => URL.createObjectURL(file));

    setFormData((prev) => ({
      ...prev,
      images: [...prev.images, ...newFiles],
    }));
    setImagePreviews((prev) => [...prev, ...newPreviews]);
  };

  const handleRemoveImage = (index: number) => {
    URL.revokeObjectURL(imagePreviews[index]);
    setFormData((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== index),
    }));
    setImagePreviews((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.name.trim() || !formData.address.trim()) {
      toast.error('Please fill in required fields');
      return;
    }

    setIsSubmitting(true);

    try {
      const photoUrls = await uploadPropertyPhotos(
        formData.images,
        getCsrfHeaders()
      );

      // Step 2: Create the property
      const createRes = await fetch('/api/properties', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getCsrfHeaders(),
        },
        body: JSON.stringify({
          ...pin,
          property_name: formData.name.trim(),
          address: formData.address.trim(),
          city: formData.city.trim() || undefined,
          postcode: formData.postcode.trim() || undefined,
          property_type: formData.propertyType,
          bedrooms: formData.bedrooms
            ? parseInt(formData.bedrooms, 10)
            : undefined,
          bathrooms: formData.bathrooms
            ? parseInt(formData.bathrooms, 10)
            : undefined,
          square_footage: formData.squareFeet
            ? Number(formData.squareFeet)
            : undefined,
          photos: photoUrls.length > 0 ? photoUrls : undefined,
        }),
      });

      if (!createRes.ok) {
        const createErr = await createRes
          .json()
          .catch(() => ({ error: 'Creation failed' }));
        throw new Error(createErr.error || 'Failed to create property');
      }

      toast.success('Property added successfully!');
      router.push('/properties');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to add property';
      toast.error(message);
      setIsSubmitting(false);
    }
  };

  const mapPin = (
    <PropertyLocationPin
      key={JSON.stringify([formData.address, formData.city, formData.postcode])}
      postcode={formData.postcode}
      value={pin}
      onChange={setPin}
    />
  );

  // Check property limit
  const propertyAccess = checkAccess('HOMEOWNER_PROPERTY_LIMIT');

  if (featureLoading) {
    return (
      <div className='min-h-screen bg-gray-50 flex items-center justify-center'>
        <div className='animate-spin rounded-full h-8 w-8 border-b-2 border-teal-600' />
      </div>
    );
  }

  if (!propertyAccess.hasAccess && propertyAccess.requiresUpgrade) {
    const limitNum =
      typeof propertyAccess.limit === 'number' ? propertyAccess.limit : 1;
    return (
      <div className='min-h-screen bg-gray-50'>
        <div className='border-b border-gray-200 bg-white'>
          <div className='max-w-3xl mx-auto px-4 sm:px-6 py-6'>
            <button
              onClick={() => router.push('/properties')}
              className='flex items-center gap-2 px-4 py-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors mb-4'
            >
              <ArrowLeft className='w-5 h-5' />
              <span className='font-medium'>Back to Properties</span>
            </button>
          </div>
        </div>
        <div className='max-w-lg mx-auto px-4 sm:px-6 py-16 text-center'>
          <div className='w-20 h-20 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-6'>
            <Lock className='w-10 h-10 text-amber-600' />
          </div>
          <h1 className='text-2xl font-semibold text-gray-900 mb-3'>
            Property limit reached
          </h1>
          <p className='text-gray-600 mb-8'>
            Your{' '}
            {tier === 'free'
              ? 'Free'
              : tier === 'landlord'
                ? 'Landlord'
                : 'current'}{' '}
            plan allows {limitNum} {limitNum === 1 ? 'property' : 'properties'}.
            {tier === 'free'
              ? ' Upgrade to Landlord for up to 25 properties.'
              : ' Upgrade to Agency for unlimited properties.'}
          </p>
          <Link
            href='/pricing'
            className='inline-flex items-center gap-2 px-6 py-3 bg-teal-600 text-white rounded-xl font-semibold hover:bg-teal-700 transition-colors'
          >
            <Crown className='w-5 h-5' />
            Upgrade Plan
          </Link>
        </div>
      </div>
    );
  }

  if (isMintEditorial) {
    return (
      <MintEditorialAddProperty
        formData={formData}
        mapPin={mapPin}
        imagePreviews={imagePreviews}
        isSubmitting={isSubmitting}
        onInputChange={handleInputChange}
        onImageUpload={handleImageUpload}
        onRemoveImage={handleRemoveImage}
        onSubmit={handleSubmit}
      />
    );
  }

  return (
    <div className='min-h-screen bg-gray-50'>
      {/* Header */}
      <div className='border-b border-gray-200 bg-white sticky top-0 z-10'>
        <div className='max-w-3xl mx-auto px-4 sm:px-6 py-6'>
          <button
            onClick={() => router.push('/properties')}
            className='flex items-center gap-2 px-4 py-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors mb-4'
          >
            <ArrowLeft className='w-5 h-5' />
            <span className='font-medium'>Back to Properties</span>
          </button>
          <h1 className='text-3xl font-semibold text-gray-900'>
            Add a property
          </h1>
        </div>
      </div>

      {/* Form */}
      <div className='max-w-3xl mx-auto px-4 sm:px-6 py-8'>
        <form onSubmit={handleSubmit} className='space-y-6'>
          {/* Property Name */}
          <div className='bg-white rounded-xl border border-gray-200 p-6'>
            <label className='block text-sm font-semibold text-gray-900 mb-2'>
              Property name
            </label>
            <input
              type='text'
              value={formData.name}
              onChange={(e) => handleInputChange('name', e.target.value)}
              className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 text-base'
              placeholder='My London Home'
              required
            />
          </div>

          {/* Property Type Selector */}
          <div className='bg-white rounded-xl border border-gray-200 p-6'>
            <label className='block text-sm font-semibold text-gray-900 mb-4'>
              Property type
            </label>
            <div className='grid grid-cols-2 sm:grid-cols-4 gap-3'>
              {propertyTypes.map((type) => (
                <button
                  key={type.value}
                  type='button'
                  onClick={() => handleInputChange('propertyType', type.value)}
                  className={`p-4 border-2 rounded-lg transition-all ${
                    formData.propertyType === type.value
                      ? 'border-teal-600 bg-teal-50'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className='mb-2 text-teal-600'>{type.icon}</div>
                  <div className='text-sm font-medium text-gray-900'>
                    {type.label}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Address */}
          <div className='bg-white rounded-xl border border-gray-200 p-6'>
            <label className='block text-sm font-semibold text-gray-900 mb-4'>
              Address
            </label>
            <div className='space-y-3'>
              <input
                type='text'
                value={formData.address}
                onChange={(e) => handleInputChange('address', e.target.value)}
                className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 text-base'
                placeholder='Street address'
                required
              />
              <div className='grid grid-cols-2 gap-3'>
                <input
                  type='text'
                  value={formData.city}
                  onChange={(e) => handleInputChange('city', e.target.value)}
                  className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 text-base'
                  placeholder='City'
                />
                <input
                  type='text'
                  value={formData.postcode}
                  onChange={(e) =>
                    handleInputChange('postcode', e.target.value)
                  }
                  className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 text-base'
                  placeholder='Postcode'
                />
              </div>
            </div>
            {mapPin}
          </div>

          {/* Property Details */}
          <div className='bg-white rounded-xl border border-gray-200 p-6'>
            <label className='block text-sm font-semibold text-gray-900 mb-4'>
              Property details
            </label>
            <div className='grid grid-cols-3 gap-4'>
              <div>
                <label className='block text-sm font-medium text-gray-600 mb-2'>
                  Bedrooms
                </label>
                <input
                  type='number'
                  value={formData.bedrooms}
                  onChange={(e) =>
                    handleInputChange('bedrooms', e.target.value)
                  }
                  min='0'
                  className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 text-base'
                  placeholder='0'
                />
              </div>
              <div>
                <label className='block text-sm font-medium text-gray-600 mb-2'>
                  Bathrooms
                </label>
                <input
                  type='number'
                  value={formData.bathrooms}
                  onChange={(e) =>
                    handleInputChange('bathrooms', e.target.value)
                  }
                  min='0'
                  step='1'
                  className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 text-base'
                  placeholder='0'
                />
              </div>
              <div>
                <label className='block text-sm font-medium text-gray-600 mb-2'>
                  Floor area (sq ft)
                </label>
                <input
                  type='number'
                  value={formData.squareFeet}
                  onChange={(e) =>
                    handleInputChange('squareFeet', e.target.value)
                  }
                  min='1'
                  max='100000'
                  className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 text-base'
                  placeholder='0'
                />
              </div>
            </div>
          </div>

          {/* Photo Upload */}
          <div>
            <label className='block text-base font-medium text-gray-900 mb-3'>
              Add photos
            </label>
            <PropertyPhotoPicker
              onFiles={handleImageUpload}
              count={imagePreviews.length}
              disabled={isSubmitting}
            />

            {/* Image Previews */}
            {imagePreviews.length > 0 && (
              <div className='grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4'>
                {imagePreviews.map((preview, index) => (
                  <div key={index} className='relative group aspect-square'>
                    <Image
                      fill
                      unoptimized
                      src={preview}
                      alt={`Preview ${index + 1}`}
                      className='w-full h-full object-cover rounded-xl'
                    />
                    <button
                      type='button'
                      onClick={() => handleRemoveImage(index)}
                      aria-label={`Remove photo ${index + 1}`}
                      className='absolute top-2 right-2 p-1.5 bg-white rounded-full shadow-md hover:bg-gray-100'
                    >
                      <X className='w-4 h-4 text-gray-700' />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className='flex items-center justify-between pt-6 border-t border-gray-200'>
            <button
              type='button'
              onClick={() => router.push('/properties')}
              className='px-6 py-3 text-gray-700 font-medium hover:bg-gray-100 rounded-xl transition-colors'
            >
              Cancel
            </button>
            <button
              type='submit'
              disabled={isSubmitting}
              className='px-8 py-3 bg-teal-600 text-white rounded-xl font-semibold hover:bg-teal-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
            >
              {isSubmitting ? 'Saving...' : 'Save property'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
