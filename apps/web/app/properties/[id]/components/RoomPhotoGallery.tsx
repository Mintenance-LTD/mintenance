'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Camera, Upload, Loader2, ImagePlus } from 'lucide-react';
import Image from 'next/image';
import toast from 'react-hot-toast';
import { getCsrfHeaders } from '@/lib/csrf-client';
import {
  roomPhotoSelectionError,
  uploadRoomPhotos,
} from '@/lib/room-photo-client';
import {
  ROOM_PHOTO_TYPES as ROOM_TYPES,
  groupRoomPhotoAlbums,
  uploadedPhotoLabel,
  type DatedRoomPhoto as RoomPhoto,
} from '@mintenance/shared';

interface RoomPhotoGalleryProps {
  propertyId: string;
}

export default function RoomPhotoGallery({
  propertyId,
}: RoomPhotoGalleryProps) {
  return <RoomPhotos key={propertyId} propertyId={propertyId} />;
}
function RoomPhotos({ propertyId }: RoomPhotoGalleryProps) {
  const [photos, setPhotos] = useState<RoomPhoto[]>([]);
  const [error, setError] = useState(false);
  const [selectedDate, setSelectedDate] = useState('all');
  const requestId = useRef(0);
  const [selectedRoom, setSelectedRoom] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mutation = useRef(false);
  const mounted = useRef(true);

  const fetchPhotos = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true);
    setError(false);
    setPhotos([]);
    try {
      const res = await fetch(`/api/properties/${propertyId}/room-photos`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('Photos unavailable');
      const data = await res.json();
      if (!Array.isArray(data.photos)) throw new Error('Invalid response');
      if (request === requestId.current) {
        setPhotos(data.photos);
        setSelectedDate('all');
      }
    } catch {
      if (request === requestId.current) setError(true);
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [propertyId]);

  useEffect(() => {
    const requests = requestId;
    mounted.current = true;
    void fetchPhotos();
    return () => {
      mounted.current = false;
      requests.current++;
    };
  }, [fetchPhotos]);

  const handleUpload = async (files: File[]) => {
    if (mutation.current || !selectedRoom || !files.length || loading || error)
      return;
    const validation = roomPhotoSelectionError(files);
    if (validation) {
      toast.error(validation);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    mutation.current = true;
    setUploading(true);

    try {
      const { ids, failed } = await uploadRoomPhotos(
        propertyId,
        selectedRoom,
        files
      );
      if (!mounted.current) return;
      toast.success(`${ids.length} photo${ids.length > 1 ? 's' : ''} uploaded`);
      if (ids.length) setSelectedDate('all');
      if (failed) toast.error(`${failed} file(s) failed`);
      await fetchPhotos();
    } catch (error) {
      if (mounted.current) {
        toast.error(error instanceof Error ? error.message : 'Upload failed');
        await fetchPhotos();
      }
    } finally {
      mutation.current = false;
      if (mounted.current) setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDelete = async (photoId: string) => {
    if (mutation.current || loading || error) return;
    if (!window.confirm('Delete this room photo? This cannot be undone.'))
      return;
    mutation.current = true;
    setDeleting(photoId);
    try {
      const csrfHeaders = await getCsrfHeaders();
      if (!mounted.current) return;
      const res = await fetch(
        `/api/properties/${propertyId}/room-photos?photoId=${photoId}`,
        { method: 'DELETE', headers: { ...csrfHeaders } }
      );
      const data = await res.json();
      if (!mounted.current) return;
      if (!res.ok || data.success !== true) {
        toast.error(
          typeof data.error === 'string' ? data.error : 'Failed to delete photo'
        );
        if (res.status === 409 || res.status === 502) await fetchPhotos();
        return;
      }
      toast.success('Photo deleted');
      await fetchPhotos();
    } catch {
      if (mounted.current) toast.error('Failed to delete photo');
    } finally {
      mutation.current = false;
      if (mounted.current) setDeleting(null);
    }
  };

  const roomPhotos = selectedRoom
    ? photos.filter((photo) => photo.room_type === selectedRoom)
    : photos;
  const grouped = [
    ...new Set(roomPhotos.map((photo) => photo.room_type)),
  ].flatMap((room) => groupRoomPhotoAlbums(roomPhotos, room));
  const albumMap = new Map<string, (typeof grouped)[number]>();
  grouped.forEach((album) => {
    const previous = albumMap.get(album.date);
    albumMap.set(
      album.date,
      previous
        ? { ...album, photos: [...previous.photos, ...album.photos] }
        : album
    );
  });
  const albums = [...albumMap.values()].sort((a, b) =>
    a.date === 'unknown'
      ? 1
      : b.date === 'unknown'
        ? -1
        : b.date.localeCompare(a.date)
  );
  const dateFilter = albums.some((album) => album.date === selectedDate)
    ? selectedDate
    : 'all';
  const visibleAlbums = albums.filter(
    (album) => dateFilter === 'all' || album.date === dateFilter
  );
  const totalPhotos = photos.length;

  return (
    <div className='p-5 bg-white border border-gray-200 rounded-xl h-full'>
      <div className='pw-record-title'>
        <span className='pw-icon'>
          <Camera size={20} />
        </span>
        <h4 className='text-sm font-semibold text-gray-900'>Room Photos</h4>
        <span className='rounded-full bg-emerald-50 px-3 py-1 text-xs text-emerald-900 ml-auto'>
          {totalPhotos} photo{totalPhotos !== 1 ? 's' : ''}
        </span>
      </div>

      <p className='pw-record-note text-sm text-gray-600'>
        Grouped by upload date (UTC). When a photo was taken is not recorded.
      </p>
      {!!photos.length && (
        <div
          className='pw-room-filters'
          role='group'
          aria-label='Quick room filters'
        >
          {[
            { value: '', label: 'All rooms' },
            ...ROOM_TYPES.filter(
              (room) =>
                selectedRoom === room.value ||
                photos.some((photo) => photo.room_type === room.value)
            ),
          ].map(({ value, label }) => (
            <button
              key={value}
              type='button'
              disabled={uploading || !!deleting}
              aria-label={label}
              aria-pressed={(selectedRoom ?? '') === value}
              className='px-3 text-sm font-medium text-slate-600 hover:bg-white aria-pressed:bg-white aria-pressed:shadow-sm aria-pressed:text-emerald-900'
              onClick={() => {
                setSelectedRoom(value || null);
                setSelectedDate('all');
              }}
            >
              {label}
              <span aria-hidden>
                {value
                  ? photos.filter((p) => p.room_type === value).length
                  : totalPhotos}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className='mb-4 flex flex-wrap items-end gap-3'>
        <label className='min-w-0 flex-1 basis-36 text-xs font-semibold text-gray-700'>
          Room for upload or filtering
          <select
            aria-label='Room'
            disabled={uploading || !!deleting}
            value={selectedRoom ?? ''}
            onChange={(event) => {
              setSelectedRoom(event.target.value || null);
              setSelectedDate('all');
            }}
            className='mt-1 block min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm'
          >
            <option value=''>All rooms</option>
            {ROOM_TYPES.map((room) => {
              const count = photos.filter(
                (photo) => photo.room_type === room.value
              ).length;
              return (
                <option key={room.value} value={room.value}>
                  {room.label}
                  {count > 0 ? ' (' + count + ')' : ''}
                </option>
              );
            })}
          </select>
        </label>
        {!loading && !error && albums.length > 1 && (
          <label className='min-w-0 flex-1 basis-40 text-xs font-semibold text-gray-700'>
            Upload date (UTC)
            <select
              value={dateFilter}
              onChange={(event) => setSelectedDate(event.target.value)}
              className='mt-1 block min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm'
            >
              <option value='all'>All dates</option>
              {albums.map((album) => (
                <option key={album.date} value={album.date}>
                  {album.label} ({album.photos.length})
                </option>
              ))}
            </select>
          </label>
        )}
        {selectedRoom && (
          <>
            <input
              ref={fileInputRef}
              type='file'
              aria-label='Choose room photos'
              disabled={uploading || !!deleting || loading || error}
              accept='image/jpeg,image/png,image/webp,image/gif'
              multiple
              className='hidden'
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = '';
                void handleUpload(files);
              }}
            />
            <button
              type='button'
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading || !!deleting || loading || error}
              aria-label={
                'Upload photos to ' +
                ROOM_TYPES.find((room) => room.value === selectedRoom)?.label
              }
              className='flex min-h-11 items-center justify-center gap-2 rounded-lg bg-teal-800 px-3 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-50'
            >
              {uploading ? (
                <Loader2 className='h-4 w-4 animate-spin' />
              ) : (
                <Upload className='h-4 w-4' />
              )}
              {uploading ? 'Uploading…' : 'Add photos'}
            </button>
          </>
        )}
      </div>

      {/* Loading state */}
      {loading && (
        <div className='flex items-center justify-center py-6'>
          <Loader2 className='w-5 h-5 animate-spin text-gray-600' />
        </div>
      )}

      {error && (
        <div
          role='alert'
          className='rounded-lg bg-red-50 p-3 text-sm text-red-900'
        >
          Photos could not be loaded.{' '}
          <button
            type='button'
            className='min-h-11 underline font-semibold'
            onClick={() => void fetchPhotos()}
          >
            Retry photos
          </button>
        </div>
      )}
      {!loading &&
        !error &&
        visibleAlbums.map((album) => (
          <section
            key={album.date}
            className='pw-photo-album mb-5'
            aria-label={album.label}
          >
            <h5 className='mb-3 text-sm font-semibold text-gray-900'>
              {album.label} · {album.photos.length} photo
              {album.photos.length === 1 ? '' : 's'}
            </h5>
            <div className='grid grid-cols-[repeat(auto-fill,minmax(min(100%,200px),1fr))] gap-3'>
              {album.photos.map((photo) => (
                <figure
                  key={photo.id}
                  className='min-w-0 rounded-lg border border-gray-200 overflow-hidden'
                >
                  <a
                    href={photo.photo_url}
                    target='_blank'
                    rel='noopener noreferrer'
                    aria-label={`View ${photo.file_name || 'room photo'} full size`}
                    className='relative block aspect-[4/3] bg-gray-100 focus-visible:outline focus-visible:outline-2'
                  >
                    <Image
                      src={photo.photo_url}
                      alt={photo.file_name || 'Room photo'}
                      fill
                      className='object-contain'
                      sizes='(max-width: 640px) 90vw, 400px'
                    />
                  </a>
                  <figcaption className='p-2 text-xs text-gray-700 break-words'>
                    <strong className='block'>
                      {ROOM_TYPES.find((room) => room.value === photo.room_type)
                        ?.label ?? 'Room not assigned'}
                    </strong>
                    {uploadedPhotoLabel(photo.created_at)}
                  </figcaption>
                  {photo.attached_to_inspection ? (
                    <p className='p-2 text-xs font-semibold text-teal-900'>
                      Protected by a saved inspection
                    </p>
                  ) : (
                    <button
                      type='button'
                      onClick={() => handleDelete(photo.id)}
                      disabled={uploading || !!deleting || loading || error}
                      aria-label={`Delete ${photo.file_name || 'room photo'}`}
                      className='min-h-11 w-full text-xs font-semibold text-red-800 hover:bg-red-50'
                    >
                      {deleting === photo.id
                        ? 'Deleting…'
                        : photo.deletion_pending
                          ? 'Retry deletion'
                          : 'Delete photo'}
                    </button>
                  )}
                </figure>
              ))}
            </div>
          </section>
        ))}

      {/* Empty states */}
      {!loading && !error && selectedRoom && roomPhotos.length === 0 && (
        <div className='flex flex-col items-center py-6 text-gray-600'>
          <ImagePlus className='w-8 h-8 mb-2' />
          <p className='text-xs'>
            No photos in{' '}
            {ROOM_TYPES.find((r) => r.value === selectedRoom)?.label} yet
          </p>
        </div>
      )}

      {!loading && !error && !selectedRoom && photos.length === 0 && (
        <div className='flex flex-col items-center py-6 text-gray-600'>
          <Camera className='w-8 h-8 mb-2' />
          <p className='text-xs'>
            No room photos yet. Choose a room to upload photos.
          </p>
        </div>
      )}
    </div>
  );
}
