'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  PropertyLocationPin,
  type PropertyPin,
} from '../../../components/PropertyLocationPin';
import { PropertyPhotoPicker } from '../../../components/PropertyPhotoPicker';
import { uploadPropertyPhotos } from '../../../components/uploadPropertyPhotos';
import { ArrowLeft, Save, X, Home, Building2, Warehouse } from 'lucide-react';
import toast from 'react-hot-toast';
import Image from 'next/image';
import { logger } from '@mintenance/shared';
import { getCsrfToken } from '@/lib/csrf-client';
import { PropertyRoomsSection } from '../../components/PropertyRoomsSection';

interface PropertyData {
  id: string;
  name: string;
  address: string;
  city: string;
  postcode: string;
  latitude?: number | null;
  longitude?: number | null;
  type: string;
  bedrooms: number;
  bathrooms: number;
  squareFeet: number;
  yearBuilt: number;
  photos: string[];
}

interface PropertyEditClientProps {
  property: PropertyData;
}

export default function PropertyEditClient({
  property,
}: PropertyEditClientProps) {
  const router = useRouter();
  const [formData, setFormData] = useState<PropertyData>(property);
  const [pin, setPin] = useState<PropertyPin | null>(null);
  const sameAddress =
    formData.address === property.address &&
    formData.city === property.city &&
    formData.postcode === property.postcode;
  const saved =
    sameAddress &&
    typeof property.latitude === 'number' &&
    typeof property.longitude === 'number'
      ? { latitude: property.latitude, longitude: property.longitude }
      : null;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [existingPhotos, setExistingPhotos] = useState<string[]>(
    property.photos
  );
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [newFilePreviews, setNewFilePreviews] = useState<string[]>([]);

  const propertyTypes = [
    { value: 'residential', label: 'Residential', icon: Home },
    { value: 'commercial', label: 'Commercial', icon: Building2 },
    { value: 'rental', label: 'Rental', icon: Warehouse },
  ];

  const handleInputChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >
  ) => {
    const { name, value } = e.target;
    if (['address', 'city', 'postcode'].includes(name)) setPin(null);
    setFormData((prev) => ({
      ...prev,
      [name]:
        name === 'bedrooms' ||
        name === 'bathrooms' ||
        name === 'squareFeet' ||
        name === 'yearBuilt'
          ? parseInt(value) || 0
          : value,
    }));
  };

  const handlePhotoUpload = (filesArr: File[]) => {
    const previews = filesArr.map((file) => URL.createObjectURL(file));
    setNewFiles((prev) => [...prev, ...filesArr]);
    setNewFilePreviews((prev) => [...prev, ...previews]);
  };

  const removeExistingPhoto = (index: number) => {
    setExistingPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  const removeNewPhoto = (index: number) => {
    URL.revokeObjectURL(newFilePreviews[index]);
    setNewFiles((prev) => prev.filter((_, i) => i !== index));
    setNewFilePreviews((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      if (existingPhotos.length + newFiles.length > 20)
        throw new Error(
          'A property can have up to 20 photos. Remove a photo and try again.'
        );
      const uploadedUrls = newFiles.length
        ? await uploadPropertyPhotos(newFiles, {
            'X-CSRF-Token': await getCsrfToken(),
          })
        : [];

      // Combine existing photos with newly uploaded ones
      const allPhotos = [...existingPhotos, ...uploadedUrls];

      const csrfToken = await getCsrfToken();
      // updatePropertySchema is `.strict()` — the property id travels in the
      // URL, so it must not leak into the body via the formData spread.
      const {
        id: _id,
        photos: _photos,
        latitude: _latitude,
        longitude: _longitude,
        ...updatePayload
      } = formData;
      const response = await fetch(`/api/properties/${property.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({
          ...updatePayload,
          ...pin,
          yearBuilt: formData.yearBuilt || null,
          photos: allPhotos,
        }),
      });

      if (response.ok) {
        toast.success('Property updated successfully!');
        router.push(`/properties/${property.id}`);
      } else {
        const error = await response.json();
        toast.error(error.message || 'Failed to update property');
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to update property';
      logger.error('Error updating property:', error, { service: 'ui' });
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className='min-w-0'>
      <div className='max-w-5xl mx-auto py-3'>
        {/* Header */}
        <div className='mb-8'>
          <button
            onClick={() => router.push(`/properties/${property.id}`)}
            className='flex items-center text-gray-600 hover:text-gray-900 mb-4'
          >
            <ArrowLeft className='w-5 h-5 mr-2' />
            Back to Property
          </button>
          <h1 className='text-3xl font-semibold text-gray-900'>
            Edit Property
          </h1>
          <p className='text-gray-600 mt-2'>Update your property information</p>
        </div>

        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className='bg-white rounded-xl shadow-sm border border-gray-200'
        >
          <div className='p-4 sm:p-8 space-y-8'>
            {/* Basic Information */}
            <div>
              <h2 className='text-xl font-semibold text-gray-900 mb-6'>
                Basic Information
              </h2>
              <div className='grid grid-cols-1 md:grid-cols-2 gap-6'>
                <div className='md:col-span-2'>
                  <label
                    htmlFor='edit-name'
                    className='block text-sm font-medium text-gray-700 mb-2'
                  >
                    Property Name
                  </label>
                  <input
                    id='edit-name'
                    type='text'
                    name='name'
                    value={formData.name}
                    onChange={handleInputChange}
                    placeholder='e.g., My Family Home'
                    className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-transparent'
                    required
                  />
                </div>

                <div className='md:col-span-2'>
                  <label className='block text-sm font-medium text-gray-700 mb-2'>
                    Property Type
                  </label>
                  <div className='grid grid-cols-1 sm:grid-cols-3 gap-2'>
                    {propertyTypes.map((type) => {
                      const Icon = type.icon;
                      return (
                        <button
                          key={type.value}
                          aria-pressed={formData.type === type.value}
                          type='button'
                          onClick={() =>
                            setFormData((prev) => ({
                              ...prev,
                              type: type.value,
                            }))
                          }
                          className={`flex items-center justify-center gap-2 sm:block p-3 rounded-lg border-2 transition-all ${
                            formData.type === type.value
                              ? 'border-teal-500 bg-teal-50'
                              : 'border-gray-200 hover:border-gray-300'
                          }`}
                        >
                          <Icon
                            className={`w-6 h-6 sm:mx-auto sm:mb-2 ${
                              formData.type === type.value
                                ? 'text-teal-600'
                                : 'text-gray-400'
                            }`}
                          />
                          <span
                            className={`text-sm font-medium ${
                              formData.type === type.value
                                ? 'text-teal-900'
                                : 'text-gray-600'
                            }`}
                          >
                            {type.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Location */}
            <div>
              <h2 className='text-xl font-semibold text-gray-900 mb-6'>
                Location
              </h2>
              <div className='grid grid-cols-1 md:grid-cols-2 gap-6'>
                <div className='md:col-span-2'>
                  <label
                    htmlFor='edit-address'
                    className='block text-sm font-medium text-gray-700 mb-2'
                  >
                    Street Address
                  </label>
                  <input
                    id='edit-address'
                    type='text'
                    name='address'
                    value={formData.address}
                    onChange={handleInputChange}
                    placeholder='123 Main Street'
                    className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-transparent'
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor='edit-city'
                    className='block text-sm font-medium text-gray-700 mb-2'
                  >
                    City
                  </label>
                  <input
                    id='edit-city'
                    type='text'
                    name='city'
                    value={formData.city}
                    onChange={handleInputChange}
                    placeholder='London'
                    className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-transparent'
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor='edit-postcode'
                    className='block text-sm font-medium text-gray-700 mb-2'
                  >
                    Postcode
                  </label>
                  <input
                    id='edit-postcode'
                    type='text'
                    name='postcode'
                    value={formData.postcode}
                    onChange={handleInputChange}
                    placeholder='SW1A 1AA'
                    className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-transparent'
                    required
                  />
                </div>
              </div>
              <PropertyLocationPin
                key={JSON.stringify([
                  formData.address,
                  formData.city,
                  formData.postcode,
                ])}
                postcode={formData.postcode}
                saved={saved}
                value={pin}
                onChange={setPin}
              />
            </div>

            {/* Property Details */}
            <div>
              <h2 className='text-xl font-semibold text-gray-900 mb-6'>
                Property Details
              </h2>
              <div className='grid grid-cols-2 md:grid-cols-4 gap-6'>
                <div>
                  <label
                    htmlFor='edit-bedrooms'
                    className='block text-sm font-medium text-gray-700 mb-2'
                  >
                    Bedrooms
                  </label>
                  <input
                    id='edit-bedrooms'
                    type='number'
                    name='bedrooms'
                    value={formData.bedrooms}
                    onChange={handleInputChange}
                    min='0'
                    className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-transparent'
                  />
                </div>

                <div>
                  <label
                    htmlFor='edit-bathrooms'
                    className='block text-sm font-medium text-gray-700 mb-2'
                  >
                    Bathrooms
                  </label>
                  <input
                    id='edit-bathrooms'
                    type='number'
                    name='bathrooms'
                    value={formData.bathrooms}
                    onChange={handleInputChange}
                    min='0'
                    className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-transparent'
                  />
                </div>

                <div>
                  <label
                    htmlFor='edit-squareFeet'
                    className='block text-sm font-medium text-gray-700 mb-2'
                  >
                    Floor area (sq ft)
                  </label>
                  <input
                    id='edit-squareFeet'
                    type='number'
                    name='squareFeet'
                    value={formData.squareFeet || ''}
                    max='100000'
                    onChange={handleInputChange}
                    min='1'
                    className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-transparent'
                  />
                </div>

                <div>
                  <label
                    htmlFor='edit-yearBuilt'
                    className='block text-sm font-medium text-gray-700 mb-2'
                  >
                    Year Built
                  </label>
                  <input
                    id='edit-yearBuilt'
                    type='number'
                    name='yearBuilt'
                    value={formData.yearBuilt || ''}
                    onChange={handleInputChange}
                    min='1800'
                    max={new Date().getFullYear()}
                    className='w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-transparent'
                  />
                </div>
              </div>
            </div>

            {/* Photos */}
            <div>
              <h2 className='text-xl font-semibold text-gray-900 mb-6'>
                Property Photos
              </h2>
              <div className='grid grid-cols-2 md:grid-cols-4 gap-4'>
                {existingPhotos.map((photo, index) => (
                  <div key={`existing-${index}`} className='relative group'>
                    <div className='aspect-square relative rounded-lg overflow-hidden bg-gray-100'>
                      <Image
                        src={photo}
                        alt={`Property photo ${index + 1}`}
                        fill
                        className='object-cover'
                      />
                      <button
                        type='button'
                        aria-label={`Remove existing photo ${index + 1}`}
                        onClick={() => removeExistingPhoto(index)}
                        className='absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full '
                      >
                        <X className='w-4 h-4' />
                      </button>
                    </div>
                  </div>
                ))}
                {newFilePreviews.map((preview, index) => (
                  <div key={`new-${index}`} className='relative group'>
                    <div className='aspect-square relative rounded-lg overflow-hidden bg-gray-100 ring-2 ring-teal-400'>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={preview}
                        alt={`New photo ${index + 1}`}
                        className='w-full h-full object-cover'
                      />
                      <button
                        type='button'
                        aria-label={`Remove new photo ${index + 1}`}
                        onClick={() => removeNewPhoto(index)}
                        className='absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full '
                      >
                        <X className='w-4 h-4' />
                      </button>
                      <span className='absolute bottom-2 left-2 text-xs bg-teal-600 text-white px-2 py-0.5 rounded'>
                        New
                      </span>
                    </div>
                  </div>
                ))}

                <div className='col-span-full'>
                  <PropertyPhotoPicker
                    onFiles={handlePhotoUpload}
                    count={newFiles.length}
                    disabled={isSubmitting}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Form Actions */}
          <div className='px-4 sm:px-8 py-6 bg-gray-50 border-t border-gray-200 flex flex-wrap gap-3 justify-between rounded-b-xl'>
            <button
              type='button'
              onClick={() => router.push(`/properties/${property.id}`)}
              className='px-6 py-3 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 font-medium transition-colors'
            >
              Cancel
            </button>
            <button
              type='submit'
              disabled={isSubmitting}
              className='px-8 py-3 bg-teal-600 text-white rounded-lg hover:bg-teal-700 font-medium transition-colors flex items-center disabled:opacity-50 disabled:cursor-not-allowed'
            >
              {isSubmitting ? (
                <>
                  <div className='animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2' />
                  Saving...
                </>
              ) : (
                <>
                  <Save className='w-5 h-5 mr-2' />
                  Save Changes
                </>
              )}
            </button>
          </div>
        </form>

        {/* Rooms — managed independently of the main form so adding a
            room doesn't wait for a Save Changes click. */}
        <div className='mt-6'>
          <PropertyRoomsSection propertyId={property.id} editable />
        </div>
      </div>
    </div>
  );
}
