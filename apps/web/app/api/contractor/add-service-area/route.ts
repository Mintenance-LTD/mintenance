import { NextResponse } from 'next/server';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import {
  BadRequestError,
  ConflictError,
  InternalServerError,
} from '@/lib/errors/api-error';
import { validateRequest } from '@/lib/validation/validator';
import { z } from 'zod';
import { withApiHandler } from '@/lib/api/with-api-handler';

import {
  forwardGeocodeUk,
  isInsideUkBounds,
} from '@/lib/services/geocoding/forward-geocode';
import { extractPostcode } from '@/lib/services/location/postcode-api';

// These are approximate city centres. Never substitute an unrelated location.
const ukCities: Record<string, { lat: number; lng: number }> = {
  london: { lat: 51.5074, lng: -0.1278 },
  manchester: { lat: 53.4808, lng: -2.2426 },
  birmingham: { lat: 52.4862, lng: -1.8904 },
  leeds: { lat: 53.8008, lng: -1.5491 },
  glasgow: { lat: 55.8642, lng: -4.2518 },
  liverpool: { lat: 53.4084, lng: -2.9916 },
  edinburgh: { lat: 55.9533, lng: -3.1883 },
  bristol: { lat: 51.4545, lng: -2.5879 },
  sheffield: { lat: 53.3811, lng: -1.4701 },
  cardiff: { lat: 51.4816, lng: -3.1791 },
  belfast: { lat: 54.5973, lng: -5.9301 },
  newcastle: { lat: 54.9783, lng: -1.6178 },
};

const schema = z.object({
  city: z.string().trim().min(1).max(200),
  state: z.string().trim().max(200).optional(),
  zipCode: z.string().trim().max(20).optional(),
  serviceRadius: z.number().min(1).max(500).default(25),
  country: z.string().trim().max(100).default('UK'),
});

export const POST = withApiHandler(
  { roles: ['contractor'], rateLimit: { maxRequests: 30 } },
  async (request, { user }) => {
    const validation = await validateRequest(request, schema);
    if (validation instanceof NextResponse) return validation;
    const { city, state, zipCode, serviceRadius, country } = validation.data;
    if (!/^(UK|GB|United Kingdom|Great Britain)$/i.test(country)) {
      throw new BadRequestError('Choose a UK service area.');
    }
    const postcode = extractPostcode(zipCode || city);
    if (zipCode && !postcode)
      throw new BadRequestError('Enter a full UK postcode.');
    const address = postcode || [city, state, 'UK'].filter(Boolean).join(', ');
    const hit = await forwardGeocodeUk(address);
    const fallback =
      !postcode && Object.prototype.hasOwnProperty.call(ukCities, city.toLowerCase())
        ? ukCities[city.toLowerCase()]
        : null;
    const latitude = hit?.latitude ?? fallback?.lat;
    const longitude = hit?.longitude ?? fallback?.lng;
    if (
      latitude == null ||
      longitude == null ||
      !isInsideUkBounds(latitude, longitude)
    ) {
      throw new BadRequestError(
        'Could not locate this area. Try a full UK postcode.'
      );
    }

    const areaName = postcode || [city, state].filter(Boolean).join(', ');
    const { data: newArea, error } = await serverSupabase
      .from('service_areas')
      .insert({
        contractor_id: user.id,
        area_name: areaName,
        city: postcode ? null : city,
        state: state || null,
        zip_code: postcode,
        postal_codes: postcode ? [postcode] : [],
        country: 'UK',
        service_radius: serviceRadius,
        radius_km: serviceRadius,
        center_latitude: latitude,
        center_longitude: longitude,
        is_active: true,
      })
      .select(
        'id,area_name,city,state,zip_code,country,radius_km,center_latitude,center_longitude,is_active,priority_level'
      )
      .single();
    if (error?.code === '23505')
      throw new ConflictError('This service area already exists.');
    if (error || !newArea) {
      logger.error('Error inserting service area', error, {
        service: 'service_areas',
        userId: user.id,
      });
      throw new InternalServerError('Failed to save service area.');
    }
    // Map visibility is a separate preference. Adding coverage must not change it.
    return NextResponse.json(
      {
        id: newArea.id,
        location: newArea.area_name,
        city: newArea.city,
        state: newArea.state,
        zipCode: newArea.zip_code,
        country: newArea.country,
        serviceRadius: newArea.radius_km,
        isActive: newArea.is_active,
        latitude: Number(newArea.center_latitude),
        longitude: Number(newArea.center_longitude),
        priority: newArea.priority_level,
      },
      { status: 201 }
    );
  }
);
