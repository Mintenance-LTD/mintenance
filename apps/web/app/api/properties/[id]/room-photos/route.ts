import { NextResponse } from 'next/server';
import { serverSupabase } from '@/lib/api/supabaseServer';
import {
  signJobStoragePath,
  resignJobStorageUrls,
} from '@/lib/api/job-storage';
import { logger } from '@mintenance/shared';
import { ForbiddenError, NotFoundError } from '@/lib/errors/api-error';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { PropertyTeamService } from '@/lib/services/property-team/PropertyTeamService';
import { requireLandlordPlan } from '@/lib/services/property-team/property-plan';
import { validateImageUpload } from '@/lib/utils/fileValidation';
import { isPropertyRoomPhotoPath } from '@/lib/api/storage-object-path';

const supabase = serverSupabase;

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const MAX_FILES_PER_UPLOAD = 10;

async function removeUploadedObject(path: string, userId: string) {
  const { error } = await supabase.storage.from('Job-storage').remove([path]);
  if (error) {
    logger.error('Failed to clean up orphaned room photo', error, {
      service: 'room_photos',
      userId,
      path,
    });
  }
}

const VALID_ROOM_TYPES = [
  'kitchen',
  'bathroom',
  'bedroom',
  'living_room',
  'dining_room',
  'garage',
  'garden',
  'exterior',
  'roof',
  'hallway',
  'office',
  'utility',
  'other',
] as const;

async function verifyPropertyAccess(
  propertyId: string,
  userId: string,
  permission: 'view' | 'edit',
  isAdmin: boolean
) {
  const { data: property, error } = await supabase
    .from('properties')
    .select('id, owner_id')
    .eq('id', propertyId)
    .single();

  if (error || !property) {
    throw new NotFoundError('Property not found');
  }
  const { authorized } = await PropertyTeamService.authorize(
    userId,
    propertyId,
    permission
  );
  if (!authorized && !isAdmin) {
    throw new ForbiddenError('You do not have access to this property');
  }
  return property;
}

/**
 * GET /api/properties/[id]/room-photos
 * List all room photos for a property
 */
export const GET = withApiHandler(
  { roles: ['homeowner', 'admin'] },
  async (_request, { user, params }) => {
    const propertyId = (await params).id as string;
    await verifyPropertyAccess(
      propertyId,
      user.id,
      'view',
      user.role === 'admin'
    );

    const { data, error } = await supabase
      .from('property_room_photos')
      .select('*,inspection_refs:property_inspection_photos(id)')
      .eq('property_id', propertyId)
      .limit(1, { referencedTable: 'inspection_refs' })
      .order('room_type')
      .order('created_at', { ascending: false });

    if (error) {
      logger.error('Failed to fetch room photos', error, {
        service: 'room_photos',
        propertyId,
      });
      return NextResponse.json(
        { error: 'Failed to fetch room photos' },
        { status: 500 }
      );
    }

    // Refresh from the persisted object path rather than returning an old
    // signed URL. Room-photo rows retain `storage_path`, so this remains
    // reliable after the original URL expires or the bucket is private.
    const freshPhotos = await Promise.all(
      (data || []).map(async ({ inspection_refs, ...photo }) => ({
        ...photo,
        attached_to_inspection: !!inspection_refs?.length,
        photo_url: (
          await resignJobStorageUrls([photo.storage_path], user.id)
        )[0],
      }))
    );

    // Group by room_type
    const grouped: Record<string, typeof data> = {};
    for (const photo of freshPhotos) {
      if (!grouped[photo.room_type]) grouped[photo.room_type] = [];
      grouped[photo.room_type].push(photo);
    }

    return NextResponse.json({ photos: freshPhotos, grouped });
  }
);

/**
 * POST /api/properties/[id]/room-photos
 * Upload photos to a specific room
 */
export const POST = withApiHandler(
  { roles: ['homeowner', 'admin'], rateLimit: { maxRequests: 30 } },
  async (request, { user, params }) => {
    const propertyId = (await params).id as string;
    const property = await verifyPropertyAccess(
      propertyId,
      user.id,
      'edit',
      user.role === 'admin'
    );
    await requireLandlordPlan(property.owner_id, user.role);

    const formData = await request.formData();
    const photoFiles = formData
      .getAll('photos')
      .filter(
        (value): value is File =>
          typeof value === 'object' &&
          value !== null &&
          'size' in value &&
          'arrayBuffer' in value
      );
    const roomType = formData.get('room_type') as string;

    if (
      !roomType ||
      !VALID_ROOM_TYPES.includes(roomType as (typeof VALID_ROOM_TYPES)[number])
    ) {
      return NextResponse.json({ error: 'Invalid room_type' }, { status: 400 });
    }

    if (!photoFiles.length) {
      return NextResponse.json(
        { error: 'No photos provided' },
        { status: 400 }
      );
    }

    if (photoFiles.length > MAX_FILES_PER_UPLOAD) {
      return NextResponse.json(
        { error: `Maximum ${MAX_FILES_PER_UPLOAD} photos per upload` },
        { status: 400 }
      );
    }

    const uploaded: Array<{
      id: string;
      photo_url: string;
      room_type: string;
    }> = [];
    const errors: string[] = [];

    for (const file of photoFiles) {
      // Validate magic bytes and extension together; client-declared MIME
      // types are forgeable and must not decide what gets stored.
      const validation = await validateImageUpload(file, MAX_FILE_SIZE);
      if (!validation.valid || !validation.detectedType) {
        errors.push(
          `${file.name}: ${validation.error || 'Invalid image file'}`
        );
        continue;
      }

      const fileExt = validation.detectedType.split('/')[1] || 'jpg';

      const sanitizedName = file.name
        .replace(/[^a-zA-Z0-9.-]/g, '_')
        .replace(/\.\./g, '')
        .substring(0, 100);
      const safeName = `${sanitizedName}-${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;
      const storagePath = `property-room-photos/${user.id}/${propertyId}/${roomType}/${safeName}`;

      const { error: uploadError } = await supabase.storage
        .from('Job-storage')
        .upload(storagePath, file, {
          cacheControl: '3600',
          upsert: false,
          contentType: validation.detectedType,
        });

      if (uploadError) {
        logger.error('Room photo upload error', uploadError, {
          service: 'room_photos',
          fileName: file.name,
        });
        errors.push(`${file.name}: Upload failed`);
        continue;
      }

      // Phase 2 storage hardening: issue a signed URL instead of a public URL
      // so the photo stays reachable once `Job-storage` flips to private.
      const photoUrl = await signJobStoragePath(storagePath);
      if (!photoUrl) {
        await removeUploadedObject(storagePath, user.id);
        errors.push(`${file.name}: Failed to sign URL`);
        continue;
      }

      const { data: row, error: insertError } = await supabase
        .from('property_room_photos')
        .insert({
          property_id: propertyId,
          room_type: roomType,
          storage_path: storagePath,
          photo_url: photoUrl,
          file_name: file.name,
          file_size: file.size,
          mime_type: validation.detectedType,
          uploaded_by: user.id,
        })
        .select('id, photo_url, room_type')
        .single();

      if (insertError) {
        logger.error('Room photo insert error', insertError, {
          service: 'room_photos',
        });
        await removeUploadedObject(storagePath, user.id);
        errors.push(`${file.name}: Failed to save metadata`);
        continue;
      }

      uploaded.push(row);
    }

    if (!uploaded.length) {
      return NextResponse.json(
        { error: 'All uploads failed', details: errors },
        { status: 500 }
      );
    }

    return NextResponse.json({
      photos: uploaded,
      uploaded: uploaded.length,
      total: photoFiles.length,
      ...(errors.length > 0 && { warnings: errors }),
    });
  }
);

/**
 * DELETE /api/properties/[id]/room-photos
 * Delete a room photo by photoId query param
 */
export const DELETE = withApiHandler(
  { roles: ['homeowner', 'admin'] },
  async (request, { user, params }) => {
    const propertyId = (await params).id as string;
    await verifyPropertyAccess(
      propertyId,
      user.id,
      'edit',
      user.role === 'admin'
    );

    const { searchParams } = new URL(request.url);
    const photoId = searchParams.get('photoId');

    if (!photoId) {
      return NextResponse.json(
        { error: 'photoId is required' },
        { status: 400 }
      );
    }

    // Reserve the row before touching storage. Inspection creation locks it
    // too, so it cannot be attached while the object is being removed.
    const { data: path, error: claimError } = await supabase.rpc(
      'begin_property_room_photo_delete',
      { p_property: propertyId, p_photo: photoId }
    );
    if (claimError?.code === 'PT409') {
      return NextResponse.json(
        {
          error:
            'This photo is evidence in a saved inspection and cannot be deleted.',
        },
        { status: 409 }
      );
    }
    if (
      claimError?.code === '22P02' ||
      (!claimError && !isPropertyRoomPhotoPath(path, propertyId))
    ) {
      return NextResponse.json({ error: 'Photo not found' }, { status: 404 });
    }
    if (claimError) {
      return NextResponse.json(
        { error: 'Could not start photo deletion. Try again.' },
        { status: 503 }
      );
    }

    // Delete from storage
    const { error: storageError } = await supabase.storage
      .from('Job-storage')
      .remove([path]);

    if (storageError) {
      logger.error('Failed to delete room photo from storage', storageError, {
        service: 'room_photos',
        path,
      });
      return NextResponse.json(
        { error: 'Failed to delete photo from storage. Please try again.' },
        { status: 502 }
      );
    }

    // Delete from DB
    const { error: deleteError } = await supabase
      .from('property_room_photos')
      .delete()
      .eq('id', photoId)
      .eq('property_id', propertyId);

    if (deleteError) {
      logger.error('Failed to delete room photo record', deleteError, {
        service: 'room_photos',
      });
      return NextResponse.json(
        { error: 'Failed to delete photo' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  }
);
