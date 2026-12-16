'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowUpRight, BriefcaseBusiness, MapPin, Ruler } from 'lucide-react';
import type {
  BidJobRoomScope,
  BidSubmissionClient2025Props,
} from './bidSubmissionTypes';

export function BidJobDetailsPanel({
  job,
  rooms,
}: {
  job: BidSubmissionClient2025Props['job'];
  rooms: BidJobRoomScope[];
}) {
  const posted = job.createdAt ? new Date(job.createdAt) : null;
  const owner = job.homeowner?.first_name?.trim() || 'Homeowner';
  const area = rooms.reduce(
    (sum, room) => sum + Number(room.size_sqm_at_post || 0),
    0
  );
  return (
    <section
      aria-label='Job details'
      className='flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2 rounded-2xl border border-[#c9ded4] bg-[#eaf4ef] p-4 sm:p-5'
    >
      <span className='hidden rounded-xl bg-white p-3 text-[#145744] sm:block'>
        <BriefcaseBusiness aria-hidden size={22} />
      </span>
      <div className='min-w-0 flex-1 basis-60 space-y-2 [overflow-wrap:anywhere]'>
        <h2 className='text-xl font-bold tracking-tight'>{job.title}</h2>
        <div className='flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#39584d]'>
          {job.category && (
            <span className='font-semibold capitalize'>
              {job.category.replace(/_/g, ' ')}
            </span>
          )}
          {job.location && (
            <span className='inline-flex items-center gap-1'>
              <MapPin aria-hidden size={15} />
              {job.location} area
            </span>
          )}
          <span>
            Posted by {owner}
            {posted &&
              Number.isFinite(posted.getTime()) &&
              ' · ' +
                posted.toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
          </span>
        </div>
        {job.description && (
          <p className='line-clamp-2 text-sm leading-relaxed text-[#374f46]'>
            {job.description}
          </p>
        )}
        {rooms.length > 0 && (
          <details className='text-sm'>
            <summary className='cursor-pointer py-2 font-semibold'>
              <Ruler className='mx-1 inline' aria-hidden size={16} /> Rooms in
              scope ({rooms.length})
              {area > 0 && ' · ' + area.toFixed(1) + ' m² measured'}
            </summary>
            <ul>
              {rooms.map((room) => (
                <li
                  key={room.id}
                  className='flex flex-wrap justify-between gap-x-3 py-1'
                >
                  <span>
                    {room.name} · {room.room_type?.replace(/_/g, ' ')}
                  </span>
                  <span>
                    {room.size_sqm_at_post != null
                      ? Number(room.size_sqm_at_post).toFixed(1) + ' m²'
                      : 'Size unknown'}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <Link
        href={`/contractor/bid/${job.id}/details`}
        target='_blank'
        rel='noopener noreferrer'
        className='inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-[#135642] hover:bg-white'
      >
        Full brief{job.photos?.length ? ' and photos' : ''}
        <ArrowUpRight aria-hidden size={16} />
        <span className='sr-only'> (opens in new tab)</span>
      </Link>
    </section>
  );
}
