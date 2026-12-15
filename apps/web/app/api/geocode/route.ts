import { lookupUkPostcode } from '@/lib/services/geocoding/forward-geocode';
import { NextResponse } from 'next/server';
import { logger } from '@mintenance/shared';
import { checkPublicRateLimit } from '@/lib/middleware/public-rate-limiter-redis';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { getClientIp } from '@/lib/request-ip';

const GEOCODING_REQUEST_TIMEOUT_MS = 8_000;

/**
 * GET /api/geocode?address=...
 * Geocode an address to get latitude/longitude
 *
 * Security:
 * - Rate limited: 10 requests/min per IP (via Redis)
 * - Server-side API key (never exposed to client)
 * - Input validation and sanitization
 * - All requests logged for abuse detection
 */
// auth-check: ok — public geocoding proxy used by the landing page's
// service-area search bar before sign-in. Server-side API key keeps
// the credential off the client; per-IP rate limit prevents abuse.
export const GET = withApiHandler(
  { auth: false, rateLimit: false },
  async (request) => {
    const rateLimitResult = await checkPublicRateLimit(request, 'search');

    if (!rateLimitResult.allowed) {
      logger.warn('Geocode rate limit exceeded', {
        service: 'geocoding',
        ip: getClientIp(request),
        remaining: rateLimitResult.remaining,
      });
      const retryAfterSec =
        rateLimitResult.retryAfter ??
        Math.ceil((rateLimitResult.reset - Date.now()) / 1000);
      return NextResponse.json(
        {
          error: 'Rate limit exceeded. Please try again later.',
          retryAfter: retryAfterSec,
        },
        {
          status: 429,
          headers: {
            'Retry-After': String(retryAfterSec),
            'X-RateLimit-Limit': '10',
            'X-RateLimit-Remaining': String(rateLimitResult.remaining),
          },
        }
      );
    }

    const searchParams = request.nextUrl.searchParams;
    const address = searchParams.get('address');

    if (!address) {
      return NextResponse.json(
        { error: 'Address parameter is required' },
        { status: 400 }
      );
    }

    if (address.length > 500) {
      return NextResponse.json(
        { error: 'Address too long (max 500 characters)' },
        { status: 400 }
      );
    }

    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      const hit = await lookupUkPostcode(address);
      if (!hit) {
        return NextResponse.json(
          { error: 'Could not locate this address. Check the full UK postcode or choose a map pin.' },
          { status: 422 }
        );
      }
      return NextResponse.json({
        latitude: hit.latitude,
        longitude: hit.longitude,
        formatted_address: hit.postcode,
        precision: 'postcode',
      });
    }

    const encodedAddress = encodeURIComponent(address);
    const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodedAddress}&key=${apiKey}`;

    const response = await fetch(url, {
      signal: AbortSignal.timeout(GEOCODING_REQUEST_TIMEOUT_MS),
    });
    const data = await response.json();

    if (data.status === 'OK' && data.results && data.results.length > 0) {
      const location = data.results[0].geometry.location;

      logger.info('Geocode request successful', {
        service: 'geocoding',
        ip: getClientIp(request),
        userAgent: request.headers.get('user-agent') || 'unknown',
        address: address.substring(0, 100),
        status: data.status,
      });

      return NextResponse.json({
        latitude: location.lat,
        longitude: location.lng,
        formatted_address: data.results[0].formatted_address,
      });
    } else {
      logger.error(
        'Geocoding error',
        new Error(`Geocoding status: ${data.status}`),
        {
          service: 'geocoding',
          status: data.status,
          errorMessage: data.error_message,
          address,
          ip: getClientIp(request),
        }
      );
      return NextResponse.json({ error: 'Address not found' }, { status: 404 });
    }
  }
);
