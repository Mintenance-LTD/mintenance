/**
 * ContractorProfile ViewModel
 *
 * Business logic for contractor profile management.
 * Fetches real contractor data from the API.
 *
 * @filesize Target: <150 lines
 * @compliance MVVM - Business logic only
 */

import { useState, useCallback, useEffect } from 'react';
import { Share, Linking, Alert } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { logger } from '../../../utils/logger';
import { mobileApiClient } from '../../../utils/mobileApiClient';
import type { ContractorPerformanceBasis } from '@mintenance/shared';

export interface ContractorProfileContext {
  /**
   * Origin context controlling which CTAs the screen exposes. Bid-review
   * mode requires `jobId`/`bidId` so the message CTA can navigate to
   * the existing thread for that job.
   */
  source?: 'bidReview' | 'general';
  jobId?: string;
  bidId?: string;
}

export interface Review {
  id: string;
  reviewerName: string;
  rating: number;
  date: string;
  comment: string;
  photos: string[];
}

interface ContractorProfileState {
  activeTab: 'photos' | 'reviews';
  contractor: {
    id: string;
    name: string;
    location: string;
    jobsCompleted: number;
    rating: number;
    reviews: number;
    bio?: string;
    skills?: string[];
    hourlyRate?: number;
    verified?: boolean;
    companyName?: string;
    phone?: string;
    profileImageUrl?: string | null;
    // R7 #9 + #11 trust signals (lazy-loaded from /api/contractors/:id)
    postcodePrefix?: string | null;
    postcodeProofCount?: number | null;
    disputeHistory?: {
      resolvedCount: number;
      unresolvedCount: number;
      avgResolutionHours?: number | null;
    };
    /**
     * Web parity (2026-07-31 audit P2-3). `responseTime`/`onTimeCompletion`/
     * `repeatCustomers` come from /api/contractors/:id/metrics (computed
     * from real jobs+bids); `yearsExperience` is platform tenure derived
     * from created_at, matching web's transform-contractor.ts. All optional
     * — the metrics call is best-effort and must never fail the profile.
     */
    responseTime?: string | null;
    performanceBasis?: ContractorPerformanceBasis;
    onTimeCompletion?: number | null;
    repeatCustomers?: number | null;
    yearsExperience?: number | null;
  };
  photos: string[];
  projects: { id: string; title: string; images: string[] }[];
  reviews: Review[];
  loading: boolean;
  error: string | null;
}

interface ContractorProfileActions {
  setActiveTab: (tab: 'photos' | 'reviews') => void;
  handleMessage: () => void;
  handleCall: () => void;
  handleVideo: () => void;
  handleShare: () => void;
  handleAddPhoto: () => void;
  refresh: () => Promise<void>;
}

export interface ContractorProfileViewModel
  extends ContractorProfileState, ContractorProfileActions {}

interface ApiContractor {
  id: string;
  name: string;
  company_name?: string;
  city?: string;
  bio?: string;
  rating: number;
  reviewCount: number;
  total_jobs_completed: number;
  skills?: string[];
  hourly_rate?: number;
  verified?: boolean;
  phone?: string;
  avatarUrl?: string | null;
  profile_image_url?: string | null;
  portfolio_images?: string[];
  portfolio?: { id: string; title: string; images: string[] }[];
  postcode_prefix?: string | null;
  postcode_proof_count?: number | null;
  dispute_history?: {
    resolved_count: number;
    unresolved_count: number;
    avg_resolution_hours: number | null;
  };
  created_at?: string;
}

/** Shape of GET /api/contractors/:id/metrics. */
interface ApiMetrics {
  responseTime?: string | null;
  onTimeCompletion?: number | null;
  repeatCustomers?: number | null;
  basis?: ContractorPerformanceBasis;
}

/**
 * Whole years since joining. Mirrors web's transform-contractor.ts so both
 * platforms describe tenure identically (it is time on Mintenance, NOT
 * self-declared trade experience).
 */
function yearsSince(createdAt?: string): number | null {
  if (!createdAt) return null;
  const joined = new Date(createdAt);
  if (Number.isNaN(joined.getTime())) return null;
  const now = new Date();
  if (joined > now) return 0;
  return Math.max(
    0,
    Math.floor(
      (now.getTime() - joined.getTime()) / (365.25 * 24 * 60 * 60 * 1000)
    )
  );
}

const DEFAULT_CONTRACTOR: ContractorProfileState['contractor'] = {
  id: '',
  name: 'Loading...',
  location: '',
  jobsCompleted: 0,
  rating: 0,
  reviews: 0,
};

export const useContractorProfileViewModel = (
  contractorId?: string,
  context: ContractorProfileContext = {}
): ContractorProfileViewModel => {
  const navigation = useNavigation<{
    navigate: (screen: string, params?: Record<string, unknown>) => void;
    getParent?: () =>
      | {
          navigate: (screen: string, params?: Record<string, unknown>) => void;
          popTo?: (screen: string, params: Record<string, unknown>) => void;
        }
      | undefined;
  }>();
  const [activeTab, setActiveTab] = useState<'photos' | 'reviews'>('photos');
  const [contractor, setContractor] =
    useState<ContractorProfileState['contractor']>(DEFAULT_CONTRACTOR);
  const [projects, setProjects] = useState<
    { id: string; title: string; images: string[] }[]
  >([]);
  const [photos, setPhotos] = useState<string[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchProfile = useCallback(async () => {
    if (!contractorId) {
      setError('No contractor ID provided');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const { contractor: data } = await mobileApiClient.get<{
        contractor: ApiContractor;
      }>(`/api/contractors/${contractorId}`);

      setContractor({
        id: data.id,
        name: data.company_name || data.name,
        location: data.city || '',
        jobsCompleted: data.total_jobs_completed || 0,
        rating: data.rating || 0,
        reviews: data.reviewCount || 0,
        bio: data.bio,
        skills: data.skills,
        hourlyRate: data.hourly_rate,
        verified: data.verified,
        companyName: data.company_name,
        phone: data.phone,
        profileImageUrl: data.avatarUrl ?? data.profile_image_url ?? null,
        postcodePrefix: data.postcode_prefix ?? null,
        postcodeProofCount: data.postcode_proof_count ?? null,
        disputeHistory: data.dispute_history
          ? {
              resolvedCount: data.dispute_history.resolved_count,
              unresolvedCount: data.dispute_history.unresolved_count,
              avgResolutionHours: data.dispute_history.avg_resolution_hours,
            }
          : undefined,
        yearsExperience: yearsSince(data.created_at),
      });

      setProjects(data.portfolio ?? []);
      setPhotos(
        (data.portfolio_images || []).filter(
          (url): url is string => typeof url === 'string' && url.length > 0
        )
      );

      // Performance metrics — best-effort. Web fetches these alongside the
      // profile (ContractorProfileClient.tsx) and mobile did not, so the
      // performance panel had nothing to show. A failure here must never
      // blank the profile: the panel degrades to "—" on its own.
      try {
        const { metrics } = await mobileApiClient.get<{ metrics?: ApiMetrics }>(
          `/api/contractors/${contractorId}/metrics`
        );
        if (metrics) {
          setContractor((prev) => ({
            ...prev,
            responseTime: metrics.responseTime ?? null,
            performanceBasis: metrics.basis,
            onTimeCompletion: metrics.onTimeCompletion ?? null,
            repeatCustomers: metrics.repeatCustomers ?? null,
          }));
        }
      } catch (metricsError) {
        logger.warn('Contractor metrics unavailable', {
          service: 'ContractorProfileViewModel',
          contractorId,
          error:
            metricsError instanceof Error
              ? metricsError.message
              : String(metricsError),
        });
      }

      // Fetch reviews
      try {
        const { reviews: reviewRows = [] } = await mobileApiClient.get<{
          reviews?: {
            id: string;
            author?: string;
            rating: number;
            comment?: string;
            date: string;
          }[];
        }>(`/api/contractors/${contractorId}/reviews`);
        setReviews(
          (reviewRows || []).map(
            (r: {
              id: string;
              author?: string;
              rating: number;
              comment?: string;
              date: string;
            }) => ({
              id: r.id,
              reviewerName: r.author || 'Anonymous',
              rating: r.rating,
              date: new Date(r.date).toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              }),
              comment: r.comment || '',
              photos: [],
            })
          )
        );
        setContractor((prev) => ({
          ...prev,
          reviews: (reviewRows || []).length,
        }));
      } catch (reviewErr) {
        logger.warn('Failed to fetch reviews', reviewErr);
      }
    } catch (err) {
      const msg =
        err instanceof Error && !(err instanceof TypeError)
          ? err.message
          : 'Failed to load profile';
      setError(msg);
      logger.error('Failed to fetch contractor profile', err);
    } finally {
      setLoading(false);
    }
  }, [contractorId]);

  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  const handleMessage = useCallback(() => {
    // Messaging requires a job thread context. Bid-review entry passes
    // `jobId` (the message thread is keyed on jobId; the thread is
    // auto-created on bid acceptance). Without a jobId we cannot route —
    // the screen's `canMessage` gate already hides the button in that
    // case, but log for observability if a caller invokes us anyway.
    const targetJobId = context.jobId;
    if (!targetJobId) {
      logger.warn('handleMessage invoked without job context', {
        contractorId: contractor.id,
        source: context.source ?? 'general',
      });
      return;
    }
    const navParams = {
      conversationId: targetJobId,
      recipientId: contractor.id,
      recipientName: contractor.name,
    };
    // The root stack owns the modal and Main. Messaging is a child of
    // Main's tab navigator, not a direct child of the modal's parent.
    const parent = navigation.getParent?.();
    const target = {
      screen: 'MessagingTab',
      params: { screen: 'Messaging', params: navParams },
    };
    if (parent?.popTo) parent.popTo('Main', target);
    else (parent ?? navigation).navigate('Main', target);
  }, [
    contractor.id,
    contractor.name,
    context.jobId,
    context.source,
    navigation,
  ]);

  const handleCall = useCallback(() => {
    if (contractor.phone) {
      Linking.openURL(`tel:${contractor.phone}`).catch(() => {
        Alert.alert('Error', 'Unable to make a phone call');
      });
    } else {
      Alert.alert(
        'No Phone Number',
        'This contractor has not provided a phone number.'
      );
    }
  }, [contractor.phone]);

  const handleVideo = useCallback(() => {
    Alert.alert(
      'Coming Soon',
      'Video calls will be available in a future update.'
    );
  }, []);

  const handleShare = useCallback(async () => {
    try {
      await Share.share({
        message: `Check out ${contractor.name} on Mintenance!`,
        title: contractor.name,
      });
    } catch (err) {
      logger.error('Failed to share profile', err);
    }
  }, [contractor.name]);

  const handleAddPhoto = useCallback(() => {
    logger.info('Add photo to gallery', { contractorId: contractor.id });
  }, [contractor.id]);

  return {
    activeTab,
    contractor,
    photos,
    projects,
    reviews,
    loading,
    error,
    setActiveTab,
    handleMessage,
    handleCall,
    handleVideo,
    handleShare,
    handleAddPhoto,
    refresh: fetchProfile,
  };
};
