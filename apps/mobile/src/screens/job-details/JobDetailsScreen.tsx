import { goToTab } from '../../navigation/hooks';
import { displayAddress } from '../../utils/displayAddress';
import {
  contractorVisitWindow,
  pastContractorVisitMessage,
  CONTRACTOR_DISPUTE_TITLE,
  CONTRACTOR_DISPUTE_NEXT_STEP,
} from '@mintenance/shared';
import { JobIssueConversations } from '../properties/components/JobIssueConversations';
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Dimensions,
  Share,
  Alert,
  BackHandler,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { LoadingSpinner, ErrorView } from '../../components/shared';
import { CommonActions, useFocusEffect } from '@react-navigation/native';
import { useJobDetailsViewModel } from './viewmodels/JobDetailsViewModel';
import { useJobBids, useMyBidForJob } from '../../hooks/useJobs';
import { BidService } from '../../services/BidService';
import { ImageCarousel } from '../../components/ui/ImageCarousel';
import { HostCard } from '../../components/ui/HostCard';
import { ContractorAssignment } from '../../components/ContractorAssignment';
import { AIAnalysisCard, JobLifecycleStepper } from './components';
import { JobRoomScope } from '../components/JobRoomScope';
import { ContractorLocationSection } from './components/ContractorLocationSection';
import { HomeownerLocationRequest } from './components/HomeownerLocationRequest';
import { JobLocationMap } from './components/JobLocationMap';
import { ContractorArrivedCard } from './components/ContractorArrivedCard';
import {
  useContractorLiveLocation,
  withLateStage,
} from '../../hooks/useContractorLiveLocation';
import { haversineDistance } from '../../services/ServiceAreasGeo';
import {
  JobAccessCard,
  type PropertyAccess,
  type PropertyContact,
} from './components/JobAccessCard';
import { JobTitleSection } from './components/JobTitleSection';
import { JobDetailsList } from './components/JobDetailsList';
import { JobBidsList, type BidListItem } from './components/JobBidsList';
import { RecommendedContractorsSection } from './components/RecommendedContractorsSection';
import { JobQuickActions } from './components/JobQuickActions';
import { LogExpenseRow } from './components/LogExpenseRow';
import { WithdrawBidButton } from './components/WithdrawBidButton';
import { TipsReceivedSection } from './components/TipsReceivedSection';
import { useAuth } from '../../contexts/AuthContext';
import type { JobsStackParamList } from '../../navigation/types';
import { firstPhotoUrls } from '../../utils/photoUrls';
import { me } from '../../design-system/mint-editorial';
import { getPriorityCTA, type CTAContext } from './JobDetailsCTA';
import { styles } from './jobDetailsStyles';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const IMAGE_CAROUSEL_HEIGHT = 200;

const CAT_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  plumbing: 'water-outline',
  electrical: 'flash-outline',
  roofing: 'home-outline',
  painting: 'color-palette-outline',
  carpentry: 'hammer-outline',
  landscaping: 'leaf-outline',
  cleaning: 'sparkles-outline',
  hvac: 'thermometer-outline',
  general: 'construct-outline',
};

type ScreenRoute = RouteProp<JobsStackParamList, 'JobDetails'>;
type ScreenNav = NativeStackNavigationProp<JobsStackParamList, 'JobDetails'>;
interface Props {
  route: ScreenRoute;
  navigation: ScreenNav;
}

/**
 * Job details page. Was a 717-line monolith. Split 2026-05-09
 * (AUDIT_PUNCH_LIST P2 #44c) into typed sub-components under
 * `job-details/components/` (`JobTitleSection`, `JobDetailsList`,
 * `JobBidsList`, `JobQuickActions`, `LogExpenseRow`,
 * `WithdrawBidButton`) and a shared bid-status-colour
 * helper at `job-details/bidStatusColors.ts`. Public behaviour
 * preserved; only the orchestration + state remain here.
 */
export const JobDetailsScreen: React.FC<Props> = ({ route, navigation }) => {
  const discovery = route?.params?.returnToDiscovery === true;
  const origin = route?.params?.returnToTab;
  const backLabel = discovery
    ? 'Back to Find Jobs'
    : origin
      ? 'Go back'
      : 'Back to jobs';
  const leaveJob = useCallback(() => {
    if (route?.params?.justPosted)
      navigation.popTo('JobsList', { postedId: route.params.jobId });
    else navigation.popTo('JobsList');
    if (discovery) goToTab(navigation, 'AddTab');
    else if (origin) goToTab(navigation, origin);
  }, [
    origin,
    discovery,
    navigation,
    route?.params?.justPosted,
    route?.params?.jobId,
  ]);
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener(
        'hardwareBackPress',
        () => {
          leaveJob();
          return true;
        }
      );
      return () => subscription.remove();
    }, [leaveJob])
  );

  const pendingScreen = (content: React.ReactNode) => (
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: me.bg }}>
      <StatusBar barStyle='dark-content' />
      <TouchableOpacity
        accessibilityRole='button'
        accessibilityLabel={backLabel}
        onPress={() => leaveJob()}
        style={{
          padding: 16,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <Ionicons name='arrow-back' size={24} color={me.forest} />
        <Text style={{ color: me.forest, fontSize: 16, fontWeight: '700' }}>
          {backLabel}
        </Text>
      </TouchableOpacity>
      {content}
    </View>
  );

  // 2026-05-26 audit-58 P3: previously `const { jobId } = route.params`
  // would throw if a deep link / notification / fallback route landed
  // here without params (or with an empty/undefined jobId). The
  // ScreenErrorBoundary above caught it but the in-screen ErrorView
  // never got a chance to render — and the boundary doesn't know the
  // route's `fallbackRoute='JobsList'` until after the crash. Guard
  // here so a malformed entry shows an actionable error instead of
  // tearing the screen down.
  const jobId = route?.params?.jobId;
  const { user } = useAuth();
  // useJobDetailsViewModel safely handles empty/undefined jobId (the
  // underlying useQuery stays disabled until a real id arrives) but
  // we still short-circuit the rest of the screen below if jobId
  // never resolves — a missing id is a hard failure for this surface.
  const viewModel = useJobDetailsViewModel(jobId ?? '');
  const insets = useSafeAreaInsets();
  const [withdrawingBid, setWithdrawingBid] = useState(false);
  // 2026-05-21 audit: the spinner could sit forever when the API was
  // slow/stuck with no feedback. After 15s of continuous loading we
  // surface a retry — the underlying query will still resolve in the
  // background if the request eventually returns.
  const [loadingTimedOut, setLoadingTimedOut] = useState(false);
  // 2026-05-23 audit: /api/jobs/:id/bids is homeowner-only (returns 403
  // for non-owners). Gate the bids fetch on ownership so contractors
  // viewing public job details don't spam 403s + retries on this
  // endpoint. Until the job loads we can't be sure of ownership, so
  // the hook stays disabled — once viewModel.job arrives we re-enable
  // for owners only.
  const isJobOwner =
    !!viewModel.job?.homeowner_id &&
    !!user?.id &&
    viewModel.job.homeowner_id === user.id;
  const isDesignatedPayer =
    !!viewModel.job?.payer_user_id &&
    !!user?.id &&
    viewModel.job.payer_user_id === user.id;
  const canManageJob = isJobOwner || isDesignatedPayer;
  const { data: bidsData, refetch: refetchBids } = useJobBids(jobId, {
    enabled: canManageJob,
  });
  // 2026-05-24 audit-26 P1: contractor-side parallel query. When a
  // contractor opens a job they don't own, /api/jobs/:id/bids 403s,
  // so useJobBids stays disabled and bidsArray is empty — that
  // collapses every "Bid Pending" / "Edit Bid" CTA back to a fresh
  // "Submit Bid", even after deep-link / notification re-entry. The
  // owner-scoped check `contractor_id = auth.uid()` on
  // /api/contractor/bids?jobId= safely returns just the caller's
  // single bid (or empty), which we merge into bidsArray below so
  // the existing CTA logic in JobDetailsCTA picks it up unchanged.
  const isContractorViewer =
    !!user?.id && user.role === 'contractor' && !isJobOwner;
  const { data: myBidData, refetch: refetchMyBid } = useMyBidForJob(jobId, {
    enabled: isContractorViewer,
  });

  useEffect(() => {
    if (!viewModel.jobLoading) {
      setLoadingTimedOut(false);
      return;
    }
    const handle = setTimeout(() => setLoadingTimedOut(true), 15_000);
    return () => clearTimeout(handle);
  }, [viewModel.jobLoading]);

  const job = viewModel.job;
  const isContractor = user?.role === 'contractor';
  const isOwner = isJobOwner;
  const isAssignedContractor =
    isContractor && !!user?.id && job?.contractor_id === user.id;
  const contractorAction = viewModel.contractorWorkflow?.contractorAction;
  const dates = job as
    { scheduledStartDate?: string; scheduledEndDate?: string } | undefined;
  const disputed =
    (canManageJob || isAssignedContractor) &&
    (contractorAction?.kind === 'dispute' ||
      viewModel.escrowStatus === 'disputed' ||
      String(job?.status) === 'disputed');
  const visit = contractorVisitWindow(
    viewModel.contractorWorkflow?.scheduledStartDate ??
      dates?.scheduledStartDate,
    viewModel.contractorWorkflow?.scheduledEndDate ?? dates?.scheduledEndDate
  );

  // Check current funding even for in-progress jobs: an old status alone
  // is not proof that payment is still held.
  const contractAccepted = viewModel.contractStatus === 'accepted';
  const canShowContractorTravel =
    ['assigned', 'in_progress'].includes(job?.status ?? '') &&
    contractAccepted &&
    !disputed &&
    viewModel.escrowStatus === 'held';

  // Live contractor position for the homeowner's "on the way" banner + map.
  // One subscription, fed to the banner, the ETA card and JobLocationMap.
  // Gated to the homeowner of a contract-accepted (or in_progress) job with a
  // contractor so contractors and pre-signed/stale jobs never open a channel.
  const contractorLive = useContractorLiveLocation(job?.id, {
    enabled: isOwner && !!job?.contractor_id && canShowContractorTravel,
  });

  // Straight-line distance (miles) from the live contractor position to the
  // job, folded into the "on the way" banner subtitle. Null until both the
  // contractor's fix and the job coordinates are known. Miles, not km — the
  // homeowner audience is UK.
  const distanceMiles = useMemo(() => {
    const pos = contractorLive.position;
    if (!pos) return null;
    const jLat = Number(job?.latitude);
    const jLng = Number(job?.longitude);
    if (!Number.isFinite(jLat) || !Number.isFinite(jLng)) return null;
    const km = haversineDistance(pos.latitude, pos.longitude, jLat, jLng);
    return km * 0.621371; // km → miles
  }, [contractorLive.position, job?.latitude, job?.longitude]);

  // Agreed appointment start, if the job has been scheduled. Rides on the job
  // object as a runtime extra (`scheduledStartDate`, camelCase) that the web
  // GET /api/jobs/[id] returns and formatJob whitelists — the canonical Job
  // type doesn't declare it, hence the cast.
  const scheduledStartMs = useMemo(() => {
    const raw = (job as { scheduledStartDate?: string | null } | null)
      ?.scheduledStartDate;
    if (!raw) return null;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : null;
  }, [job]);

  // Effective stage for the homeowner surfaces: the GPS-derived stage, with a
  // 'late' overlay when the contractor is en route past the agreed start.
  // Computed each render (not memoised) so the flip happens as soon as the
  // deadline passes on the next realtime location tick — cheap enough.
  const travelStage = withLateStage(contractorLive.stage, { scheduledStartMs });

  // Homeowners get the full list from useJobBids; contractors get
  // their own single bid (zero or one row) from useMyBidForJob. The
  // arrays never overlap because the two queries are mutually
  // exclusive (gated on isJobOwner vs isContractorViewer above).
  const ownerBids = (Array.isArray(bidsData) ? bidsData : []) as BidListItem[];
  const myBidArray: BidListItem[] = myBidData
    ? [myBidData as unknown as BidListItem]
    : [];
  const bidsArray: BidListItem[] =
    ownerBids.length > 0 ? ownerBids : myBidArray;
  const myPendingBid =
    isContractor && user?.id
      ? bidsArray.find(
          (b) =>
            (b.contractorId === user.id || b.contractor_id === user.id) &&
            b.status === 'pending'
        )
      : null;

  const handleWithdrawBid = useCallback(() => {
    if (!myPendingBid || !user?.id) return;
    Alert.alert('Withdraw Bid', 'Are you sure you want to withdraw your bid?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Withdraw',
        style: 'destructive',
        onPress: async () => {
          setWithdrawingBid(true);
          try {
            // Audit step 11 (2026-04-29): pass jobId from route params
            // so BidService doesn't need a server-side bid → job lookup.
            await BidService.withdrawBid(myPendingBid.id, jobId);
            Alert.alert(
              'Bid Withdrawn',
              'Your bid has been withdrawn successfully.'
            );
            refetchBids();
            // 2026-05-24 audit-26 P1: contractors hit the contractor-
            // scoped query, not /api/jobs/:id/bids, so the owner
            // refetch above is a no-op for them. Refetch the
            // contractor's own bid so the CTA flips back to
            // "Submit Bid" after a successful withdrawal.
            refetchMyBid();
            viewModel.refetchJob();
          } catch {
            Alert.alert('Error', 'Failed to withdraw bid. Please try again.');
          } finally {
            setWithdrawingBid(false);
          }
        },
      },
    ]);
  }, [myPendingBid, user?.id, refetchBids, refetchMyBid, viewModel, jobId]);

  // 2026-05-26 audit-58 P3: deep link / fallback route arrived
  // without a usable jobId. Render a clear error rather than
  // letting useJobDetailsViewModel sit in a permanent "loading"
  // state with a disabled query.
  if (!jobId) {
    return (
      <ErrorView
        message='Missing job reference. The link you opened did not include a job id.'
        onBack={() => leaveJob()}
      />
    );
  }
  if (viewModel.jobLoading && !loadingTimedOut) {
    return pendingScreen(<LoadingSpinner message='Loading job details...' />);
  }
  if (viewModel.jobError || (viewModel.jobLoading && loadingTimedOut)) {
    return pendingScreen(
      <ErrorView
        message={
          viewModel.jobError
            ? 'Failed to load job details'
            : 'Still loading — check your connection?'
        }
        onRetry={() => {
          setLoadingTimedOut(false);
          viewModel.refetchJob();
        }}
      />
    );
  }
  if (!job) {
    return <ErrorView message='Job not found' onBack={() => leaveJob()} />;
  }

  // Normalize the mixed photo shapes the API returns. Job rows can
  // carry photos either as plain URL strings or as `{file_url|...}`
  // objects depending on which read path served them.
  const photos = firstPhotoUrls(job.photos, job.images);
  const hasPhotos = photos.length > 0;
  const locationStr = displayAddress(
    typeof job.location === 'string' ? job.location : job.city || ''
  );
  const jobLat = typeof job.latitude === 'number' ? job.latitude : null;
  const jobLng = typeof job.longitude === 'number' ? job.longitude : null;
  const hasJobCoords = jobLat != null && jobLng != null && !!locationStr;
  // While the contractor is en route, the location map is promoted to a live
  // hero near the top of the screen (the fused "on the way" banner + map);
  // otherwise it stays in its normal lower section. Rendering it in exactly
  // one place keeps a single MapView mounted.
  const showLiveHero = isOwner && contractorLive.isTraveling && hasJobCoords;
  const budget = job.budget || job.budget_min || 0;
  const urgency = job.urgency || job.priority || 'medium';
  const categoryIcon =
    CAT_ICONS[job.category?.toLowerCase() || ''] || 'construct-outline';
  const daysAgo = Math.floor(
    (Date.now() -
      new Date(job.created_at || job.createdAt || Date.now()).getTime()) /
      (1000 * 3600 * 24)
  );

  // 2026-05-01 audit P0 (`contractor_locations = 0` root cause): the
  // location section was previously gated on `in_progress` only, but
  // production has never had a job in that state. Showing it on
  // `assigned` too lets the contractor share location during travel —
  // the actual product intent. Auto-start still requires permission.
  // 2026-06-18: additionally require the contract to be accepted before
  // `assigned` qualifies, so the section never appears during the unsigned
  // Contract phase (see `canShowContractorTravel` above).
  const showLocationTracking = canShowContractorTravel;

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top, backgroundColor: me.bg },
      ]}
    >
      <StatusBar barStyle='dark-content' />
      <ScrollView
        style={styles.scrollView}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 120 }}
      >
        {hasPhotos ? (
          <ImageCarousel
            images={photos}
            fallbackIcon={categoryIcon}
            height={IMAGE_CAROUSEL_HEIGHT}
            width={SCREEN_WIDTH}
            showDots
            gradientOverlay
          />
        ) : (
          <View style={styles.placeholderHero}>
            <Ionicons name={categoryIcon} size={64} color={me.ink3} />
          </View>
        )}

        <TouchableOpacity
          style={[styles.backButton, { top: 8 }]}
          onPress={() => leaveJob()}
          accessibilityRole='button'
          accessibilityLabel='Go back'
        >
          <Ionicons name='arrow-back' size={24} color={me.onBrand} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.shareButton, { top: 8 }]}
          onPress={() => {
            Share.share({
              message: `${job.title} - Check out this job on Mintenance: https://www.mintenance.co.uk/jobs/${encodeURIComponent(job.id)}`,
            });
          }}
          accessibilityRole='button'
          accessibilityLabel='Share this job'
        >
          <Ionicons name='share-outline' size={22} color={me.onBrand} />
        </TouchableOpacity>

        {(disputed ||
          (job.status === 'assigned' &&
            visit?.passed &&
            (canManageJob || isAssignedContractor))) && (
          <View
            style={{
              gap: 8,
              padding: 16,
              marginHorizontal: 18,
              marginVertical: 10,
              borderRadius: 16,
              backgroundColor: me.warnBg,
            }}
          >
            {!disputed && visit?.passed && (
              <Text style={{ color: me.warnFg, fontWeight: '600' }}>
                Visit window passed · {visit.label}.{' '}
                {isContractor
                  ? pastContractorVisitMessage(contractorAction ?? undefined)
                  : 'Confirm access or agree a new date before the visit.'}
              </Text>
            )}
            {disputed && (
              <>
                <Text
                  style={{
                    fontWeight: '700',
                    color: me.warnFg,
                    fontSize: 16,
                  }}
                >
                  {CONTRACTOR_DISPUTE_TITLE} · Payment paused
                </Text>
                <Text style={{ color: me.ink2, lineHeight: 20 }}>
                  {contractorAction?.detail ?? CONTRACTOR_DISPUTE_NEXT_STEP}
                </Text>
                <TouchableOpacity
                  accessibilityRole='button'
                  onPress={() =>
                    navigation.navigate(
                      'DisputeDetails',
                      contractorAction?.escrowId
                        ? { escrowId: contractorAction.escrowId }
                        : { jobId: job.id }
                    )
                  }
                >
                  <Text
                    style={{
                      color: me.brand2,
                      paddingVertical: 12,
                      fontWeight: '600',
                    }}
                  >
                    View dispute
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}

        {!disputed && (
          <JobLifecycleStepper
            jobStatus={job.status}
            contractStatus={viewModel.contractStatus}
          />
        )}
        <JobTitleSection
          title={job.title}
          urgency={urgency}
          locationStr={locationStr}
          daysAgo={daysAgo}
        />

        {!!user?.id &&
          (canManageJob || isAssignedContractor) &&
          viewModel.contractStatus === 'accepted' &&
          ['assigned', 'in_progress'].includes(job.status) && (
            <View style={styles.sectionPadded}>
              <TouchableOpacity
                accessibilityRole='button'
                onPress={() =>
                  navigation.navigate('JobWorkWindow', { jobId: job.id })
                }
              >
                <View
                  style={{
                    flexDirection: 'row',
                    gap: 10,
                    alignItems: 'center',
                    padding: 14,
                    borderRadius: 14,
                    backgroundColor: me.brandSoft,
                  }}
                >
                  <Ionicons
                    name='calendar-outline'
                    size={21}
                    color={me.brand2}
                  />
                  <Text
                    style={{
                      flex: 1,
                      fontSize: 15,
                      fontWeight: '600',
                      color: me.brand2,
                    }}
                  >
                    {visit
                      ? (visit.passed ? 'Previous visit · ' : '') + visit.label
                      : 'View schedule and work dates'}
                  </Text>
                  <Ionicons
                    name='chevron-forward'
                    size={18}
                    color={me.brand2}
                  />
                </View>
              </TouchableOpacity>
            </View>
          )}
        {isAssignedContractor && (
          <View style={styles.sectionPadded}>
            {job.status === 'assigned' &&
              viewModel.contractStatus === 'accepted' && (
                <>
                  <Text style={styles.sectionLabel}>Start checklist</Text>
                  <Text>
                    {viewModel.escrowStatus === 'held'
                      ? 'Customer payment secured'
                      : viewModel.escrowStatus === 'pending'
                        ? 'Payment is settling'
                        : !viewModel.escrowStatus
                          ? 'Waiting for homeowner payment'
                          : 'Check the payment status before starting'}
                  </Text>
                  {!!viewModel.contractorStartRestriction && (
                    <Text>{viewModel.contractorStartRestriction}</Text>
                  )}
                  <Text>
                    {viewModel.beforePhotoCount
                      ? 'Before photos uploaded'
                      : 'Upload at least one before photo on site'}
                  </Text>
                  {visit?.passed && (
                    <TouchableOpacity
                      accessibilityRole='button'
                      onPress={() =>
                        navigation.dispatch(
                          CommonActions.navigate('RescheduleBooking', {
                            bookingId: job.id,
                          })
                        )
                      }
                    >
                      <Text
                        style={{
                          color: me.brand2,
                          fontWeight: '700',
                          paddingVertical: 14,
                        }}
                      >
                        Propose a new visit time
                      </Text>
                    </TouchableOpacity>
                  )}
                </>
              )}
            {viewModel.contractorEscrowId && (
              <TouchableOpacity
                accessibilityRole='button'
                onPress={() => {
                  if (viewModel.contractorEscrowId)
                    navigation.navigate('ContractorPaymentDetails', {
                      escrowId: viewModel.contractorEscrowId,
                    });
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    borderRadius: 14,
                    minHeight: 52,
                    paddingHorizontal: 14,
                    backgroundColor: me.bg2,
                  }}
                >
                  <Ionicons name='receipt-outline' size={20} color={me.brand} />
                  <Text
                    style={{
                      flex: 1,
                      fontSize: 15,
                      fontWeight: '600',
                      color: me.ink,
                    }}
                  >
                    View payment record
                  </Text>
                  <Ionicons name='chevron-forward' size={18} color={me.brand} />
                </View>
              </TouchableOpacity>
            )}
          </View>
        )}

        {showLiveHero && jobLat != null && jobLng != null && (
          <View style={styles.sectionPadded}>
            <JobLocationMap
              address={locationStr}
              latitude={jobLat}
              longitude={jobLng}
              contractorLocation={contractorLive.position}
              stage={travelStage}
              eta={contractorLive.eta}
              distanceMiles={distanceMiles}
            />
          </View>
        )}

        {/* On arrival the live hero collapses (showLiveHero goes false, so the
            map drops back to its normal section) and this compact card hands
            the homeowner off to the work phase. */}
        {isOwner && contractorLive.hasArrived && (
          <ContractorArrivedCard
            arrivedAtIso={contractorLive.lastFix}
            jobStatus={job.status}
          />
        )}

        <View style={styles.divider} />

        {job.homeowner && (
          <View style={styles.sectionPadded}>
            <Text style={styles.sectionLabel}>Posted by</Text>
            <HostCard
              name={
                [job.homeowner.first_name, job.homeowner.last_name]
                  .filter(Boolean)
                  .join(' ') || 'Homeowner'
              }
              avatar={job.homeowner.profile_image_url}
              rating={job.homeowner.rating}
              metadata={
                job.homeowner.jobs_count
                  ? `${job.homeowner.jobs_count} jobs posted`
                  : undefined
              }
            />
          </View>
        )}

        <View style={styles.divider} />

        <JobDetailsList
          category={job.category}
          urgency={urgency}
          status={job.status}
        />

        <View style={styles.divider} />

        <View style={styles.sectionPadded}>
          <Text style={styles.sectionLabel} accessibilityRole='header'>
            Description
          </Text>
          <Text style={styles.description}>
            {job.description || 'No further description provided.'}
          </Text>
          {job.public_instructions?.map((line, index) => (
            <View key={index} style={styles.actionRow}>
              <Ionicons name='clipboard-outline' size={19} color={me.brand} />
              <Text style={styles.actionNote}>{line}</Text>
            </View>
          ))}
          {isContractor && job.status === 'posted' && !job.contractor_id && (
            <View
              style={{
                gap: 4,
                borderTopWidth: 1,
                borderColor: me.line,
                paddingTop: 12,
              }}
            >
              <Text style={styles.actionTitle}>
                {budget > 0
                  ? 'Customer budget · £' +
                    Number(budget).toLocaleString('en-GB', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })
                  : 'Quote your own price'}
              </Text>
              <Text style={styles.actionNote}>
                Include labour, materials and travel. The exact address is
                shared after assignment.
              </Text>
            </View>
          )}
        </View>

        {!showLiveHero && jobLat != null && jobLng != null ? (
          <>
            <View style={styles.divider} />
            <View style={styles.sectionPadded}>
              <JobLocationMap
                address={locationStr}
                latitude={jobLat}
                longitude={jobLng}
                contractorLocation={contractorLive.position}
                stage={travelStage}
              />
            </View>
          </>
        ) : null}

        {/* 2026-05-23 audit: surface property access details to the
            assigned contractor (key_safe_code is server-gated by the
            1h-before-scheduled-start window — we just render
            whatever the API returns). Homeowners don't need this on
            the job detail (their property page owns the edit).
            2026-05-24 audit-30 P1: also pass propertyContacts so the
            "& contacts" half of the card actually renders. */}
        {isAssignedContractor
          ? (() => {
              const enriched = job as unknown as {
                propertyAccess?: PropertyAccess | null;
                propertyContacts?: PropertyContact[] | null;
              };
              const hasAccess = !!enriched.propertyAccess;
              const hasContacts =
                Array.isArray(enriched.propertyContacts) &&
                enriched.propertyContacts.length > 0;
              if (!hasAccess && !hasContacts) return null;
              return (
                <>
                  <View style={styles.divider} />
                  <View style={styles.sectionPadded}>
                    <JobAccessCard
                      access={enriched.propertyAccess ?? null}
                      contacts={enriched.propertyContacts ?? null}
                    />
                  </View>
                </>
              );
            })()
          : null}

        {canManageJob && bidsArray.length > 0 && (
          <>
            <View style={styles.divider} />
            <JobBidsList bids={bidsArray} />
          </>
        )}

        {/* Recommended contractors (Phase 3, 2026-07-17): additive,
            homeowner-only ranked surface while the job is open for
            bids. The API is homeowner-gated; bid list + homeowner
            choice unchanged. */}
        {isOwner && job.status === 'posted' && !job.contractor_id && job.id && (
          <>
            <View style={styles.divider} />
            <RecommendedContractorsSection jobId={job.id} />
          </>
        )}

        {(viewModel.aiAnalysis || viewModel.aiLoading || viewModel.aiError) && (
          <>
            <View style={styles.divider} />
            <View style={styles.sectionPadded}>
              <AIAnalysisCard
                isHomeowner={canManageJob}
                aiAnalysis={viewModel.aiAnalysis}
                aiLoading={viewModel.aiLoading}
                aiError={viewModel.aiError}
                onRetry={() => job && viewModel.loadAIAnalysis(job)}
              />
            </View>
          </>
        )}

        {/* Property Rooms Slice 3 — frozen room scope.
            JobRoomScope self-renders nothing for jobs with no scope,
            so the layout is unchanged for legacy jobs. */}
        {job.id ? (
          <View style={styles.sectionPadded}>
            <JobRoomScope jobId={job.id} />
          </View>
        ) : null}

        {isOwner && job.status === 'posted' && (
          <>
            <View style={styles.divider} />
            <View style={styles.sectionPadded}>
              <ContractorAssignment
                job={job}
                onContractorAssigned={viewModel.handleContractorAssigned}
              />
            </View>
          </>
        )}

        {myPendingBid && (
          <>
            <View style={styles.divider} />
            <View style={styles.sectionPadded}>
              <WithdrawBidButton
                withdrawing={withdrawingBid}
                onPress={handleWithdrawBid}
              />
            </View>
          </>
        )}

        {isAssignedContractor && showLocationTracking && (
          <>
            <View style={styles.divider} />
            <View style={styles.sectionPadded}>
              <ContractorLocationSection
                jobId={job.id}
                destination={
                  job.latitude != null && job.longitude != null
                    ? { latitude: job.latitude, longitude: job.longitude }
                    : undefined
                }
              />
            </View>
          </>
        )}

        {isOwner && showLocationTracking && job.contractor_id && (
          <>
            <View style={styles.divider} />
            <View style={styles.sectionPadded}>
              <HomeownerLocationRequest jobId={job.id} live={contractorLive} />
            </View>
          </>
        )}

        {isAssignedContractor && showLocationTracking && (
          <>
            <View style={styles.divider} />
            <View style={styles.sectionPadded}>
              <LogExpenseRow
                onPress={() => {
                  // Expenses lives under ProfileTab → ProfileStack →
                  // Expenses. Cross-stack navigate through the parent
                  // tab navigator.
                  const parent = navigation.getParent?.() as
                    | { navigate: (name: string, params?: unknown) => void }
                    | undefined;
                  parent?.navigate('ProfileTab', {
                    initial: false,
                    screen: 'Expenses',
                    params: { jobId: job.id, jobTitle: job.title },
                  });
                }}
              />
            </View>
          </>
        )}

        <View style={styles.divider} />

        {(canManageJob || isAssignedContractor) && (
          <TouchableOpacity
            accessibilityRole='button'
            onPress={() =>
              navigation.navigate('QuoteAmendments', { jobId: job.id })
            }
            style={{
              minHeight: 52,
              paddingHorizontal: 16,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <Ionicons name='create-outline' size={20} color={me.ink2} />
            <Text
              style={{
                flex: 1,
                color: me.ink,
                fontSize: 15,
                fontWeight: '600',
              }}
            >
              Quote amendments
            </Text>
            <Ionicons name='chevron-forward' size={17} color={me.ink3} />
          </TouchableOpacity>
        )}
        <JobQuickActions
          onReschedulePress={
            (canManageJob || isAssignedContractor) && job.status === 'assigned'
              ? () =>
                  navigation.dispatch(
                    CommonActions.navigate('RescheduleBooking', {
                      bookingId: job.id,
                    })
                  )
              : undefined
          }
          jobId={job.id}
          onDisputeDetailsPress={
            viewModel.escrowStatus && canManageJob
              ? () => navigation.navigate('DisputeDetails', { jobId: job.id })
              : undefined
          }
          onContractPress={
            viewModel.contractStatus && (isOwner || isAssignedContractor)
              ? () => navigation.navigate('ContractView', { jobId: job.id })
              : undefined
          }
          jobTitle={job.title}
          isOwner={isOwner}
          canApprove={canManageJob}
          status={job.status}
          canReportProblem={
            (canManageJob || isAssignedContractor) &&
            ['in_progress', 'completed'].includes(job.status) &&
            ['held', 'awaiting_homeowner_approval'].includes(
              viewModel.escrowStatus ?? ''
            )
          }
          isCompletionConfirmedByHomeowner={
            !!(job as CTAContext['job']).completion_confirmed_by_homeowner
          }
          onTimelinePress={() =>
            navigation.navigate('JobTimeline', { jobId: job.id })
          }
          onEditPress={() => navigation.navigate('JobEdit', { jobId: job.id })}
          // 2026-05-24 audit-27 P1: the quick-action sign-off used to
          // open JobSignOffScreen which only shows text + an Approve
          // button — bypassing the before/after photo review. The main
          // sticky CTA already goes to PhotoReview (which has the same
          // Approve/Request Changes mutations PLUS the BeforeAfterSlider
          // homeowners are supposed to see before releasing escrow).
          // Route the quick action there too so both entry points
          // surface the photo evidence.
          onSignOffPress={() =>
            navigation.navigate('PhotoReview', { jobId: job.id })
          }
          onDisputePress={() =>
            navigation.navigate('Dispute', {
              jobId: job.id,
              jobTitle: job.title,
            })
          }
        />

        {/* Tips received (contractor read-only mirror of the web
            TipJarCard). Gated on completed + contractor — the GET
            in TipsReceivedSection is also RLS-scoped so a homeowner
            can't bypass and see the section. Renders null with no
            completed tips landed (silent UX). */}
        <TipsReceivedSection
          jobId={job.id}
          visible={
            isContractor && isAssignedContractor && job.status === 'completed'
          }
        />
        {(isOwner || isAssignedContractor) && (
          <JobIssueConversations jobId={job.id} />
        )}
      </ScrollView>

      {!disputed &&
        getPriorityCTA({
          visitPassed: visit?.passed,
          job: job as CTAContext['job'],
          isOwner,
          isPayer: isDesignatedPayer,
          isContractor,
          userId: user?.id,
          budget,
          navigation,
          contractStatus: viewModel.contractStatus,
          contractHomeownerSigned: viewModel.contractHomeownerSigned,
          escrowStatus: viewModel.escrowStatus,
          contractorStartRestriction: viewModel.contractorStartRestriction,
          contractorAction,
          hasReviewed: viewModel.hasReviewed,
          beforePhotoCount: viewModel.beforePhotoCount,
          afterPhotoCount: viewModel.afterPhotoCount,
          bidsArray,
        })}
    </View>
  );
};

export default JobDetailsScreen;
