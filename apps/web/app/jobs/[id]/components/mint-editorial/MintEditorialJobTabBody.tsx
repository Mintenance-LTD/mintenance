'use client';

/* eslint-disable @next/next/no-img-element */

/**
 * Tab-body slot for MintEditorialJobDetail. Extracted so the parent
 * stays under the 500-line MDC cap. Pure presentation — caller owns
 * the tab state and routes the right Bid list through.
 */

import React from 'react';
import { ImageLightbox } from '../ImageLightbox';
import Link from 'next/link';
import type { Bid } from '../BidCard';
import {
  formatGBP,
  type JobShape,
  type PropertyShape,
} from './MintEditorialJobCards';
import { CompareBidsTable } from './CompareBidsTable';
import { MintEditorialJobTimeline } from './MintEditorialJobTimeline';
import { BuildingAssessmentDisplay } from '../BuildingAssessmentDisplay';
import type { Phase1BuildingAssessment } from '@/lib/services/building-surveyor/types';

export type TabKey =
  | 'overview'
  | 'bids'
  | 'photos'
  | 'messages'
  | 'payments'
  | 'timeline';

interface PhotoRecord {
  id: string;
  photo_url: string;
  created_at?: string | null;
}

interface LifecycleData {
  contractStatus?: string | null;
  contractContractorSignedAt?: string | null;
  contractHomeownerSignedAt?: string | null;
  escrowFundedAt?: string | null;
  escrowReleasedAt?: string | null;
  escrowStatus?: string | null;
  dispute?: import('@/lib/disputes/presentation').JobDispute;
  bidCount?: number;
  pendingBidCount?: number;
  completionConfirmed: boolean;
}

interface Props {
  tab: TabKey;
  job: JobShape;
  property?: PropertyShape | null;
  pendingBids: Bid[];
  /** Full bids list (including accepted / rejected) — Timeline tab
   *  emits one event per bid received. The Bids tab continues to
   *  render only pending bids via `pendingBids`. */
  allBids?: Bid[];
  photos: string[];
  beforePhotos?: PhotoRecord[];
  afterPhotos?: PhotoRecord[];
  /** Latest `building_assessments` row for this job (or null). The
   *  Overview tab renders the AI Building Assessment card from
   *  `.assessment_data` when present, or a "Run analysis" CTA when
   *  the assessment is missing but photos exist. */
  buildingAssessment?: Record<string, unknown> | null;
  lifecycle?: LifecycleData;
  selectedId: string | null;
  recommendedId: string | null;
  onSelect: (id: string) => void;
}

export function MintEditorialJobTabBody({
  tab,
  job,
  pendingBids,
  allBids,
  photos,
  beforePhotos,
  afterPhotos,
  buildingAssessment,
  lifecycle,
  selectedId,
  recommendedId,
  onSelect,
}: Props) {
  const [openPhoto, setOpenPhoto] = React.useState<number | null>(null);
  const aiAssessmentData =
    (buildingAssessment?.assessment_data as
      | Phase1BuildingAssessment
      | undefined) ?? null;
  const showAiCard =
    tab === 'overview' && (aiAssessmentData || photos.length > 0);
  // Derived from allBids (not pendingBids) so a job past the bidding stage
  // reports its accepted bid rather than claiming it is still waiting.
  const acceptedBid =
    (allBids ?? []).find((b) => b.status === 'accepted') ?? null;
  return (
    <div className='col' style={{ gap: 18, minWidth: 0 }}>
      {tab === 'bids' ||
      (tab === 'overview' && !acceptedBid && pendingBids.length > 0) ? (
        pendingBids.length > 0 ? (
          <CompareBidsTable
            bids={pendingBids}
            selectedId={selectedId}
            recommendedId={recommendedId}
            onSelect={onSelect}
            jobId={job.id}
          />
        ) : acceptedBid ? (
          // 2026-07-21: previously fell straight through to "Waiting for
          // bids" once the bid was accepted, because only PENDING bids were
          // considered. On a job with a signed contract and an assigned
          // contractor that read as though nothing had happened.
          <div className='card card-pad' style={{ textAlign: 'center' }}>
            <h2 className='t-h4' style={{ marginBottom: 6 }}>
              Bid accepted
            </h2>
            <p className='t-body'>
              {formatGBP(acceptedBid.amount)} with{' '}
              {acceptedBid.contractor.company_name ||
                [
                  acceptedBid.contractor.first_name,
                  acceptedBid.contractor.last_name,
                ]
                  .filter(Boolean)
                  .join(' ') ||
                'your contractor'}
              . Bidding is closed — see Timeline for what happens next.
            </p>
          </div>
        ) : (
          <div className='card card-pad' style={{ textAlign: 'center' }}>
            <h2 className='t-h4' style={{ marginBottom: 6 }}>
              Waiting for bids
            </h2>
            <p className='t-body'>
              New bids will appear here for you to compare.
            </p>
          </div>
        )
      ) : null}

      {tab === 'photos' && (
        <div className='card card-pad'>
          <h2 className='t-h4'>Photos attached to the job</h2>
          <p className='t-body'>
            {photos.length
              ? `${photos.length} job photos`
              : 'No job photos were attached.'}
          </p>
          <p className='t-meta'>
            Work evidence is tracked separately in the timeline.{' '}
            {beforePhotos?.length ?? 0} before · {afterPhotos?.length ?? 0}{' '}
            after.
          </p>
          {job.status === 'completed' && Boolean(afterPhotos?.length) && (
            <a href='#photo-review' className='t-meta underline'>
              View completion evidence
            </a>
          )}
        </div>
      )}
      {(tab === 'overview' || tab === 'photos') && photos.length > 0 ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns:
              'repeat(auto-fill,minmax(min(100%,126px),1fr))',
            gap: 10,
          }}
        >
          {(tab === 'photos' ? photos : photos.slice(0, 6)).map((src, i) => (
            <button
              type='button'
              key={i}
              aria-label={`Open job photo ${i + 1} of ${photos.length}`}
              onClick={() => setOpenPhoto(i)}
              style={{
                aspectRatio: '4 / 3',
                borderRadius: 12,
                background: 'var(--me-bg-2)',
                border: '1px solid var(--me-line)',
                overflow: 'hidden',
              }}
            >
              <img
                src={src}
                alt={`Job photo ${i + 1}`}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                }}
              />
            </button>
          ))}
          {openPhoto !== null && photos[openPhoto] && (
            <ImageLightbox
              images={photos}
              currentIndex={openPhoto}
              onNavigate={setOpenPhoto}
              onClose={() => setOpenPhoto(null)}
            />
          )}
        </div>
      ) : null}

      {showAiCard ? (
        // BuildingAssessmentDisplay carries its own Tailwind chrome
        // (white card, indigo/purple accents). Wrapping the embed in
        // `me-legacy-fit` lets the override layer in mint-editorial.css
        // map the Tailwind colors to the mint palette so the card
        // doesn't clash with the rest of the Overview surface.
        // Visual diff from the legacy view = none beyond the colour
        // mapping; the same component renders the mismatch warning,
        // damage type, severity, etc.
        <div className='me-legacy-fit'>
          <BuildingAssessmentDisplay
            assessment={aiAssessmentData}
            jobId={job.id}
            jobCategory={job.category}
            photoUrls={photos}
          />
        </div>
      ) : null}

      {tab === 'overview' ? (
        <div className='card card-pad'>
          <h2 className='t-h4' style={{ marginBottom: 10 }}>
            Job brief
          </h2>
          <p
            className='t-body'
            style={{
              whiteSpace: 'pre-wrap',
              lineHeight: 1.6,
              marginBottom: 12,
            }}
          >
            {job.description || 'No description provided.'}
          </p>
          {photos.length > 0 && (
            <span className='badge badge-mute'>
              {photos.length} {photos.length === 1 ? 'photo' : 'photos'}
            </span>
          )}
        </div>
      ) : null}

      {tab === 'messages' ? (
        <div className='card card-pad'>
          <h2 className='t-h4' style={{ marginBottom: 8 }}>
            Messages
          </h2>
          <p className='t-body' style={{ marginBottom: 12 }}>
            Conversation lives in the dedicated inbox.
          </p>
          <Link
            href={`/messages?jobId=${job.id}`}
            className='btn btn-primary btn-sm'
          >
            Open thread →
          </Link>
        </div>
      ) : null}

      {tab === 'payments' ? (
        <div className='card card-pad'>
          <h2 className='t-h4' style={{ marginBottom: 8 }}>
            Payments
          </h2>
          <p className='t-body' style={{ marginBottom: 12 }}>
            See the escrow status and any released funds for this job on the
            Payments page.
          </p>
          <Link
            href={`/payments?jobId=${job.id}`}
            className='btn btn-secondary btn-sm'
          >
            View payments →
          </Link>
        </div>
      ) : null}

      {tab === 'timeline' ? (
        <MintEditorialJobTimeline
          job={job}
          allBids={allBids ?? pendingBids}
          beforePhotos={beforePhotos ?? []}
          afterPhotos={afterPhotos ?? []}
          lifecycle={{
            contractStatus: lifecycle?.contractStatus,
            contractContractorSignedAt: lifecycle?.contractContractorSignedAt,
            contractHomeownerSignedAt: lifecycle?.contractHomeownerSignedAt,
            escrowFundedAt: lifecycle?.escrowFundedAt,
            escrowReleasedAt: lifecycle?.escrowReleasedAt,
            escrowStatus: lifecycle?.escrowStatus,
            dispute: lifecycle?.dispute,
            completionConfirmed: !!lifecycle?.completionConfirmed,
          }}
        />
      ) : null}
    </div>
  );
}
