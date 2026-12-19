import {
  PropertySegments,
  PropertyPanel,
  workspaceStyles as ws,
} from './components/PropertyWorkspaceUI';
import { TenancyInspections } from './components/TenancyInspections';
import { PropertyTimeline } from './components/PropertyTimeline';
import { PropertyViewSwitcher } from '../../components/properties/PropertyViewSwitcher';
import { usePropertyView } from '../../hooks/usePropertyView';
import {
  showPropertyTool,
  isOpenPropertyJob,
  PROPERTY_JOB_STATUS_LABELS,
} from '@mintenance/shared';
import { RoomPhotoAlbums } from './components/RoomPhotoAlbums';
import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Alert,
  StatusBar,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp } from '@react-navigation/native';
import { LoadingSpinner, ErrorView } from '../../components/shared';
import { useAuth } from '../../contexts/AuthContext';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
// 2026-05-23 audit: direct `supabase` access removed — both the
// property fetch (audit-11) and the property-jobs fetch (audit-13)
// now route through the server API for the proper access contract.
import { mobileApiClient } from '../../utils/mobileApiClient';
import type { Property } from '@mintenance/types';
import type { ProfileStackParamList } from '../../navigation/types';
import { goBackSafe } from '../../navigation/hooks';
import { Badge } from '../../components/ui/Badge/Badge';
import { me } from '../../design-system/mint-editorial';
import { styles, CATEGORY_ICONS } from './PropertyDetailStyles';

import { SpendingAnalytics } from './components/SpendingAnalytics';
import { RecurringMaintenance } from './components/RecurringMaintenance';
import { TenantContacts } from './components/TenantContacts';
import { PropertyContacts } from './components/PropertyContacts';
import { TenantReportingLinks } from './components/TenantReportingLinks';
import { TeamAccess } from './components/TeamAccess';
import { ComplianceCertificates } from './components/ComplianceCertificates';
import { PropertyRoomsSection } from './components/PropertyRoomsSection';
import { PropertyAccessSection } from './components/PropertyAccessSection';
import { PropertyFiles } from './components/PropertyFiles';

// 2026-05-23 audit: added 'access' tab. Mobile previously had no
// access-editing surface at all; the homeowner had to switch to web
// to set the lock-box code / access notes / utility locations.
type Tab =
  | 'overview'
  | 'access'
  | 'maintenance'
  | 'tenancy'
  | 'documents'
  | 'assessments'
  | 'manage'
  | 'timeline';

// 2026-05-23 audit: shape the API response into the narrower shape
// PropertyHealthScore + SpendingAnalytics expect (both define their
// own `Job` interface with `budget: number` required). The shared
// `@mintenance/types` Job has `budget?: number` (optional), which
// won't satisfy those downstream consumers — so we keep a local
// shape here that matches the consumer contract exactly.
import { JobSearchService } from '../../services/JobSearchService';
interface PropertyJobRow {
  archived_at?: string | null;
  id: string;
  status: string;
  budget: number;
  created_at: string;
  category?: string;
  title?: string;
}

// 2026-05-26 audit-57 P2: capability flags driven by the `_role`
// surfaced by /api/properties/[id] (audit-57 server change). Mirrors
// PropertyTeamService's PERMISSION_MATRIX so the rendered UI hides
// rows the server would 4xx anyway — viewers no longer see Edit /
// Delete / Manage Team buttons that just throw on tap.
type PropertyRoleApi =
  | 'owner'
  | 'admin'
  | 'manager'
  | 'viewer'
  | 'platform_admin'
  | null
  | undefined;
function capsForRole(role: PropertyRoleApi) {
  const r = role ?? 'viewer';
  const isOwnerOrAdmin = r === 'owner' || r === 'platform_admin';
  const isOrgAdmin = r === 'admin'; // property-team 'admin' role
  const isManager = r === 'manager';
  return {
    canEdit: isOwnerOrAdmin || isOrgAdmin || isManager,
    canDelete: isOwnerOrAdmin,
    canManageReporting: isOwnerOrAdmin || isOrgAdmin || isManager,
    canManageTeam: isOwnerOrAdmin || isOrgAdmin,
    canManageMaintenance: isOwnerOrAdmin || isOrgAdmin || isManager,
    canManageContacts: isOwnerOrAdmin || isOrgAdmin || isManager,
    canEditAccess: isOwnerOrAdmin || isOrgAdmin || isManager,
    canRunAssessment: isOwnerOrAdmin,
  };
}
interface Props {
  navigation: NativeStackNavigationProp<
    ProfileStackParamList,
    'PropertyDetail'
  >;
  route: RouteProp<ProfileStackParamList, 'PropertyDetail'>;
}

const TABS: {
  key: Tab;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { key: 'overview', label: 'Overview', icon: 'home-outline' },
  { key: 'access', label: 'Access', icon: 'key-outline' },
  { key: 'maintenance', label: 'Maintenance', icon: 'construct-outline' },
  { key: 'tenancy', label: 'Tenancy & inspections', icon: 'clipboard-outline' },
  { key: 'documents', label: 'Documents', icon: 'document-text-outline' },
  { key: 'assessments', label: 'Assessments', icon: 'scan-outline' },
  { key: 'manage', label: 'Manage', icon: 'settings-outline' },
  { key: 'timeline', label: 'Timeline', icon: 'time-outline' },
];

export const PropertyDetailScreen: React.FC<Props> = ({
  navigation,
  route,
}) => {
  // 2026-05-27 audit-74 P3: defensive guard against malformed nav
  // params (deep link missing propertyId, notification routing
  // fallback, error-boundary retry that lost state). Same hardening
  // pattern as JobDetailsScreen audit-58 #248 and BidSubmissionScreen
  // audit-73 P3. Renders a controlled error state below instead of
  // throwing on undefined destructure.
  const params = route.params as { propertyId?: string } | undefined;
  const propertyId = params?.propertyId;
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { view } = usePropertyView();
  const [refreshing, setRefreshing] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const tabsRef = useRef<ScrollView>(null);
  const offsets = useRef<Partial<Record<Tab, number>>>({});
  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [documentSection, setDocumentSection] = useState<
    'certificates' | 'files' | 'room-photos'
  >('certificates');
  const [manageSection, setManageSection] = useState<'people' | 'settings'>(
    'people'
  );
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [jobFilter, setJobFilter] = useState<'open' | 'all'>('open');

  const {
    data: property,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['property', propertyId, user?.id],
    queryFn: async () => {
      // 2026-05-23 audit: previously read properties directly via
      // supabase. The properties RLS policy only grants
      // owner/admin/org_member SELECT — team members invited via the
      // /properties/[id]/team flow were getting an empty result here,
      // so shared property viewing didn't work even when the team
      // membership row existed. /api/properties/[id] is service-role
      // backed and checks owner/admin/org/team membership server-side,
      // which is the auth contract this screen actually needs.
      const res = await mobileApiClient.get<{ property: Property } | Property>(
        `/api/properties/${propertyId}`
      );
      const raw =
        (res as { property?: Property })?.property ?? (res as Property);
      if (!raw || raw.id !== propertyId)
        throw new Error('Property response could not be confirmed');
      return raw as Property;
    },
    enabled: !!user && !!propertyId,
  });

  const {
    data: jobsData,
    error: jobsError,
    isLoading: jobsLoading,
    refetch: refetchJobs,
  } = useQuery({
    queryKey: ['property-jobs', propertyId, user?.id],
    queryFn: async () => {
      // 2026-05-23 audit: previously direct-queried supabase. Live
      // jobs RLS is broad (non-draft visibility) — any authenticated
      // user guessing a property_id could pull its full job history,
      // and team/tenant access wouldn't match the property surface.
      // /api/properties/[id]/jobs is service-role backed and gates on
      // the same owner/admin check the property route uses, so the
      // job history honours the same access contract as the property
      // detail itself.
      //
      // 2026-05-26 audit-57 P2: removed the blanket try/catch that
      // returned `[]` on any failure. That masked permission
      // mismatches (audit-57 P1 — team members getting 404 from this
      // route) and backend errors as "no jobs", so the empty state
      // looked identical whether the property had no jobs or whether
      // the API was broken. Let react-query surface the error so the
      // UI can render a real failure indicator below.
      type ApiJobRow = {
        archived_at?: string | null;
        id: string;
        title: string;
        status: string;
        budget: number | string | null;
        category: string | null;
        created_at: string;
        completed_at: string | null;
      };
      const res = await mobileApiClient.get<
        { jobs?: ApiJobRow[] } | ApiJobRow[]
      >(`/api/properties/${propertyId}/jobs`);
      const rows = Array.isArray(res)
        ? res
        : (res as { jobs?: ApiJobRow[] })?.jobs;
      if (!Array.isArray(rows))
        throw new Error('Property jobs response was incomplete');
      // Older property history responses omit archived_at. Only join records
      // already visible via the property endpoint. Never add unrelated jobs.
      const archiveDates = new Map<string, string | null>();
      if (
        user?.role === 'homeowner' &&
        propertyId &&
        rows.some(
          (r) => r.archived_at === undefined && isOpenPropertyJob(r.status)
        )
      ) {
        const personal = await JobSearchService.getPropertyJobs(propertyId);
        for (const j of personal) archiveDates.set(j.id, j.archived_at ?? null);
      }
      // Coerce into the shared Job shape so downstream consumers
      // (PropertyHealthScore, SpendingAnalytics) typecheck. budget
      // is NUMERIC from Postgres — arrives as a string via
      // supabase-js — coerce to number so sum/avg math works.
      return rows.map<PropertyJobRow>((r) => {
        const rawBudget = r.budget;
        // budget is NUMERIC from Postgres — string at the
        // supabase-js boundary. PropertyHealthScore /
        // SpendingAnalytics want `budget: number` required, so
        // default missing to 0 (downstream reducers already
        // tolerate 0 — see SpendingAnalytics `j.budget || 0`).
        const numericBudget =
          typeof rawBudget === 'number'
            ? rawBudget
            : rawBudget != null && Number.isFinite(Number(rawBudget))
              ? Number(rawBudget)
              : 0;
        return {
          id: r.id,
          archived_at: r.archived_at ?? archiveDates.get(r.id),
          title: r.title,
          status: r.status,
          budget: numericBudget,
          category: r.category ?? undefined,
          created_at: r.created_at,
        };
      });
    },
    enabled: !!user && !!propertyId,
    // Only retry transient failures; treat auth/404 as deterministic.
    retry: (failureCount, err) => {
      const apiErr = err as { statusCode?: number; status?: number };
      const code = apiErr?.statusCode ?? apiErr?.status;
      if (code === 401 || code === 403 || code === 404) return false;
      return failureCount < 2;
    },
  });

  // 2026-05-26 audit-57 P2: derive capabilities from the API's
  // `_role` hint. Defaults to viewer-equivalent locks if the field is
  // missing (older app builds / unparseable responses).
  const propertyRole = (property as { _role?: PropertyRoleApi } | undefined)
    ?._role;
  const caps = capsForRole(propertyRole);
  const docsSection =
    !caps.canManageMaintenance && documentSection === 'files'
      ? 'certificates'
      : documentSection;
  const canOpenParticipantJob =
    propertyRole === 'owner' || propertyRole === 'platform_admin';

  const propertyJobs = (jobsData || []).filter(
    (job) => canOpenParticipantJob || job.status !== 'draft'
  );
  const activeJobs = propertyJobs.filter(
    (j) => !j.archived_at && isOpenPropertyJob(j.status)
  );
  const visibleJobs = jobFilter === 'open' ? activeJobs : propertyJobs;
  const completedJobs = propertyJobs.filter((j) => j.status === 'completed');
  // 2026-05-22 audit C5: jobs.budget is Postgres NUMERIC, serialised
  // as a string by supabase-js. `sum + (j.budget || 0)` with a string
  // budget silently concatenates and the "Total Spent" tile renders
  // garbage like "0100.00150.00". Coerce defensively.
  const totalSpent = completedJobs.reduce((sum, j) => {
    const raw = j.budget ?? 0;
    const n = typeof raw === 'number' ? raw : Number(raw);
    return sum + (Number.isFinite(n) ? n : 0);
  }, 0);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await mobileApiClient.delete(`/api/properties/${propertyId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['properties'] });
      goBackSafe(navigation, 'Properties');
    },
    onError: (err: unknown) => {
      // 2026-05-26 audit-65 P2: previously every error collapsed to
      // a generic "We could not delete this property" alert, hiding
      // the 409 blocker payload (active jobs / open reports / open
      // tickets) the server sends. Inspect the apiClient's error
      // shape; surface blocker[0].message verbatim when present,
      // otherwise fall back to the generic copy.
      type ApiErr = {
        status?: number;
        statusCode?: number;
        response?: {
          status?: number;
          data?: {
            error?: string;
            blockers?: { message?: string }[];
          };
        };
        data?: {
          error?: string;
          blockers?: { message?: string }[];
        };
      };
      const e = err as ApiErr;
      const status = e?.response?.status ?? e?.statusCode ?? e?.status;
      const data = e?.response?.data ?? e?.data;
      const blockerMessages = (data?.blockers ?? [])
        .map((b) => b.message)
        .filter((m): m is string => !!m);
      const message =
        status === 409 && blockerMessages.length > 0
          ? blockerMessages.join('\n\n')
          : (data?.error ??
            'We could not delete this property. Please try again or contact support.');
      Alert.alert(
        status === 409 ? 'Cannot delete this property yet' : 'Delete Failed',
        message
      );
    },
  });

  // 2026-05-23 audit-15 P2: previously this screen ran a generic
  // "are you sure" alert then immediately called DELETE — homeowners
  // had no idea what would be preserved (compliance certs, tenancy
  // records, jobs history) vs cascade-deleted (room photos). The
  // server already exposes `/api/properties/[id]/delete-preview`
  // (the web flow uses it) — wire mobile to the same endpoint so the
  // confirmation alert lists real counts.
  type DeletePreview = {
    preserved: Record<string, number>;
    cascaded: Record<string, number>;
    preservedTotal: number;
    cascadedTotal: number;
    retentionNotes?: {
      gas_safety_certificate_years?: number;
      eicr_years?: number;
      tenancy_records_years?: number;
    };
  };
  const PRESERVED_LABELS: Record<string, string> = {
    compliance_certificates: 'compliance certificate',
    property_tenants: 'tenant record',
    property_contacts: 'contact',
    anonymous_reports: 'tenant report',
    recurring_schedules: 'recurring schedule',
    jobs: 'job',
  };
  const CASCADED_LABELS: Record<string, string> = {
    property_room_photos: 'room photo',
    // 2026-05-26 audit-65 P1: maintenance_tickets.property_id is
    // CASCADE live; portfolio users would silently lose ticket
    // history. Surface them in the preview alongside room photos.
    maintenance_tickets: 'maintenance ticket',
  };
  const pluralize = (n: number, singular: string) =>
    `${n} ${singular}${n === 1 ? '' : 's'}`;

  const formatDeletePreview = (preview: DeletePreview): string => {
    const preservedLines = Object.entries(preview.preserved)
      .filter(([, n]) => (n ?? 0) > 0)
      .map(([k, n]) => `• ${pluralize(n, PRESERVED_LABELS[k] ?? k)} retained`);
    const cascadedLines = Object.entries(preview.cascaded)
      .filter(([, n]) => (n ?? 0) > 0)
      .map(
        ([k, n]) =>
          `• ${pluralize(n, CASCADED_LABELS[k] ?? k)} permanently deleted`
      );

    const lines: string[] = [];
    if (preservedLines.length > 0) {
      lines.push('What we keep (for legal / audit reasons):');
      lines.push(...preservedLines);
    }
    if (cascadedLines.length > 0) {
      if (lines.length > 0) lines.push('');
      lines.push('What goes away:');
      lines.push(...cascadedLines);
    }
    if (lines.length === 0) {
      lines.push('No linked records — safe to delete.');
    }
    return lines.join('\n');
  };

  const favoriteMutation = useMutation({
    mutationFn: async () => {
      if (isFavorite) {
        await mobileApiClient.delete(
          `/api/properties/favorites?property_id=${propertyId}`
        );
      } else {
        await mobileApiClient.post('/api/properties/favorites', {
          property_id: propertyId,
        });
      }
    },
    onSuccess: () => {
      setIsFavorite(!isFavorite);
      queryClient.invalidateQueries({ queryKey: ['properties'] });
    },
  });

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        refetch(),
        refetchJobs(),
        queryClient.invalidateQueries({ queryKey: ['compliance', propertyId] }),
        queryClient.invalidateQueries({
          queryKey: ['recurring-maintenance', propertyId],
        }),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleDelete = async () => {
    // 2026-05-26 audit-65 P2: previously this fell back to a
    // generic "couldn't load summary" prompt and let the user delete
    // anyway — they could blow away records sight-unseen. Now a
    // preview failure blocks the action and tells the user to refresh.
    let previewBody: string;
    try {
      const preview = await mobileApiClient.get<DeletePreview>(
        `/api/properties/${propertyId}/delete-preview`
      );
      previewBody = formatDeletePreview(preview);
    } catch {
      Alert.alert(
        'Cannot verify impact',
        'We couldn’t check what would be affected by deleting this property. Please pull to refresh and try again, or contact support if this persists.'
      );
      return;
    }

    Alert.alert(
      'Delete this property?',
      `${previewBody}\n\nThis cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => deleteMutation.mutate(),
        },
      ]
    );
  };

  // audit-74 P3: explicit missing-propertyId render path. A bad deep
  // link / notification fallback lands here without params; render
  // a controlled error before any data-dependent code runs.
  if (!propertyId)
    return (
      <ErrorView
        message='Property reference missing. Please open the property from your portfolio.'
        onBack={() => goBackSafe(navigation, 'Properties')}
      />
    );
  if (accessDenied)
    return (
      <ErrorView
        message='Property access is no longer available.'
        onBack={() => goBackSafe(navigation, 'Properties')}
      />
    );
  if (isLoading) return <LoadingSpinner message='Loading property...' />;
  if (error)
    return <ErrorView message='Failed to load property' onRetry={refetch} />;
  if (!property)
    return <ErrorView message='Property not found' onRetry={refetch} />;

  const formatType = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const renderOverviewTab = () =>
    jobsLoading ? (
      <LoadingSpinner message='Loading property jobs...' />
    ) : jobsError ? (
      <ErrorView
        message='Could not load property jobs. Please retry.'
        onRetry={refetchJobs}
      />
    ) : (
      <>
        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <Ionicons name='briefcase-outline' size={22} color={me.brand2} />
            <Text style={styles.statNumber}>{activeJobs.length}</Text>
            <Text style={styles.statLabel}>Open jobs</Text>
          </View>
          <View style={styles.statCard}>
            <Ionicons
              name='checkmark-circle-outline'
              size={22}
              color={me.brand2}
            />
            <Text style={styles.statNumber}>{completedJobs.length}</Text>
            <Text style={styles.statLabel}>Completed</Text>
          </View>
          <View style={styles.statCard}>
            <Ionicons name='cash-outline' size={22} color={me.accent} />
            <Text style={[styles.statNumber, { color: me.brand }]}>
              {'\u00A3'}
              {totalSpent >= 1000
                ? `${(totalSpent / 1000).toFixed(1)}k`
                : totalSpent}
            </Text>
            <Text style={styles.statLabel}>Completed job budgets</Text>
          </View>
        </View>

        {showHistory && <SpendingAnalytics jobs={propertyJobs} />}
        <TouchableOpacity
          accessibilityRole='button'
          style={[
            ws.row,
            {
              backgroundColor: me.brandSoft,
              borderRadius: 12,
              paddingHorizontal: 14,
              marginVertical: 14,
            },
          ]}
          onPress={() => {
            setShowHistory(!showHistory);
            setJobFilter('open');
          }}
        >
          <Ionicons name='construct-outline' size={22} color={me.brand2} />
          <Text style={ws.rowText}>
            {showHistory
              ? 'Show property summary'
              : `Review ${activeJobs.length} open jobs`}
          </Text>
          <Ionicons name='chevron-forward' size={20} color={me.brand2} />
        </TouchableOpacity>

        <View style={styles.section}>
          <View style={styles.jobHistoryHeader}>
            <Text style={styles.sectionTitle}>
              {showHistory
                ? 'Job history'
                : activeJobs.length > 2
                  ? `Open jobs · 2 of ${activeJobs.length}`
                  : 'Open jobs'}
            </Text>
          </View>
          {showHistory && (
            <View style={styles.statsRow}>
              {(['open', 'all'] as const).map((filter) => (
                <TouchableOpacity
                  key={filter}
                  accessibilityRole='button'
                  accessibilityState={{ selected: jobFilter === filter }}
                  onPress={() => setJobFilter(filter)}
                >
                  <Text>{filter === 'open' ? 'Open jobs' : 'All jobs'}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
          {jobsError ? (
            // 2026-05-26 audit-57 P2: render a real failure state so a
            // permissions mismatch / backend error doesn't read as "no
            // jobs". Tap retries the query.
            <TouchableOpacity
              style={styles.emptyJobsWrap}
              onPress={() =>
                queryClient.invalidateQueries({
                  queryKey: ['property-jobs', propertyId, user?.id],
                })
              }
              accessibilityRole='button'
              accessibilityLabel='Retry loading jobs'
            >
              <View style={styles.emptyJobsIcon}>
                <Ionicons
                  name='alert-circle-outline'
                  size={20}
                  color={me.errFg}
                />
              </View>
              <Text style={[styles.emptyJobsText, { color: me.errFg }]}>
                Could not load jobs for this property. Tap to retry.
              </Text>
            </TouchableOpacity>
          ) : (showHistory ? visibleJobs : activeJobs).length === 0 ? (
            <View style={styles.emptyJobsWrap}>
              <View style={styles.emptyJobsIcon}>
                <Ionicons name='briefcase-outline' size={20} color={me.ink3} />
              </View>
              <Text style={styles.emptyJobsText}>
                {jobFilter === 'open'
                  ? 'No open jobs recorded.'
                  : 'No jobs for this property yet.'}
              </Text>
            </View>
          ) : (
            (showHistory ? visibleJobs : activeJobs.slice(0, 2)).map((job) => {
              const cat =
                CATEGORY_ICONS[(job.category ?? '').toLowerCase()] ??
                CATEGORY_ICONS.general;
              return (
                <TouchableOpacity
                  key={job.id}
                  style={styles.jobCard}
                  onPress={() => {
                    if (canOpenParticipantJob) {
                      (navigation as ReturnType<typeof Object>).navigate(
                        'JobsTab',
                        {
                          screen: 'JobDetails',
                          params: { jobId: job.id, returnToTab: 'ProfileTab' },
                        }
                      );
                    } else {
                      navigation.navigate('PropertyRepair', {
                        propertyId,
                        jobId: job.id,
                      });
                    }
                  }}
                  accessibilityRole='button'
                  accessibilityLabel={`View ${job.title}`}
                  activeOpacity={0.7}
                >
                  <View
                    style={[
                      styles.jobCatIcon,
                      { backgroundColor: cat?.bg ?? '#F5F5F5' },
                    ]}
                  >
                    <Ionicons
                      name={cat?.icon ?? 'construct-outline'}
                      size={18}
                      color={cat?.color ?? '#616161'}
                    />
                  </View>
                  <View style={styles.jobRowInfo}>
                    <Text style={styles.jobRowTitle} numberOfLines={1}>
                      {job.title}
                    </Text>
                    <Text style={styles.jobRowDate}>
                      {new Date(job.created_at).toLocaleDateString('en-GB', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </Text>
                  </View>
                  <View style={styles.jobRowRight}>
                    {job.budget ? (
                      <Text style={styles.jobRowBudget}>
                        {'\u00A3'}
                        {job.budget.toLocaleString()}
                      </Text>
                    ) : null}
                    <Badge
                      variant={
                        job.status === 'completed'
                          ? 'success'
                          : job.status === 'in_progress'
                            ? 'primary'
                            : 'warning'
                      }
                      size='sm'
                    >
                      {job.archived_at
                        ? 'Archived'
                        : (PROPERTY_JOB_STATUS_LABELS[job.status] ??
                          'Status unavailable')}
                    </Badge>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Property facts</Text>
          <View style={styles.specGrid}>
            <View style={styles.specTile}>
              <View
                style={[styles.specTileIcon, { backgroundColor: '#DBEAFE' }]}
              >
                <Ionicons name='business-outline' size={16} color='#3B82F6' />
              </View>
              <Text style={styles.specTileValue}>
                {formatType(property.property_type ?? 'N/A')}
              </Text>
              <Text style={styles.specTileLabel}>Type</Text>
            </View>
            <View style={styles.specTile}>
              <View
                style={[styles.specTileIcon, { backgroundColor: '#EDE9FE' }]}
              >
                <Ionicons name='bed-outline' size={16} color='#8B5CF6' />
              </View>
              <Text style={styles.specTileValue}>
                {property.bedrooms ?? '-'}
              </Text>
              <Text style={styles.specTileLabel}>Bedrooms</Text>
            </View>
            <View style={styles.specTile}>
              <View
                style={[styles.specTileIcon, { backgroundColor: '#D1FAE5' }]}
              >
                <Ionicons name='water-outline' size={16} color='#10B981' />
              </View>
              <Text style={styles.specTileValue}>
                {property.bathrooms ?? '-'}
              </Text>
              <Text style={styles.specTileLabel}>Bathrooms</Text>
            </View>
            <View style={styles.specTile}>
              <View
                style={[styles.specTileIcon, { backgroundColor: '#FEF3C7' }]}
              >
                <Ionicons name='calendar-outline' size={16} color='#F59E0B' />
              </View>
              <Text style={styles.specTileValue}>
                {property.year_built ?? '-'}
              </Text>
              <Text style={styles.specTileLabel}>Year Built</Text>
            </View>
          </View>
          {property.square_footage != null && (
            <View style={styles.sizeRow}>
              <Ionicons name='resize-outline' size={16} color={me.ink2} />
              <Text style={styles.sizeText}>
                {property.square_footage} sq ft
              </Text>
            </View>
          )}
        </View>

        {/* 2026-06-08 audit: removed the dead "NOTES" block. `Property.notes`
          is flagged "Not in DB but kept for backward compat" in
          @mintenance/types and live `public.properties` has no `notes`
          column (only `access_notes`, which the PropertyAccessSection below
          already renders + edits). The GET route does `select('*')`, so
          `property.notes` was always undefined and this block never
          rendered. Matches audit-74's removal of the dead notes field from
          AddProperty/EditProperty. */}

        <View style={ws.card}>
          <TouchableOpacity
            style={ws.row}
            accessibilityRole='button'
            onPress={() => setRoomsOpen(true)}
          >
            <Ionicons name='bed-outline' size={22} color={me.ink2} />
            <Text style={ws.rowText}>Rooms</Text>
            <Ionicons name='chevron-forward' size={18} color={me.ink2} />
          </TouchableOpacity>
          {caps.canRunAssessment && (
            <TouchableOpacity
              style={ws.row}
              accessibilityRole='button'
              onPress={() => setActiveTab('assessments')}
            >
              <Ionicons name='clipboard-outline' size={22} color={me.ink2} />
              <Text style={ws.rowText}>Assessments</Text>
              <Ionicons name='chevron-forward' size={18} color={me.ink2} />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={ws.row}
            accessibilityRole='button'
            onPress={() => {
              setShowHistory(!showHistory);
              setJobFilter('all');
            }}
          >
            <Ionicons name='time-outline' size={22} color={me.ink2} />
            <Text style={ws.rowText}>Job history</Text>
            <Ionicons name='chevron-forward' size={18} color={me.ink2} />
          </TouchableOpacity>
        </View>
        {caps.canManageMaintenance && (
          <TouchableOpacity
            accessibilityRole='button'
            style={ws.primary}
            onPress={() =>
              (navigation as ReturnType<typeof Object>).navigate('JobsTab', {
                screen: 'JobPosting',
              })
            }
          >
            <Ionicons name='add' size={22} color={me.onBrand} />
            <Text style={ws.primaryText}>Post a job</Text>
          </TouchableOpacity>
        )}
        <Text style={styles.statLabel}>
          Completed budgets are job budgets, not confirmed payments.
        </Text>
      </>
    );

  // 2026-05-23 audit: surface the homeowner-side Access editor.
  // Reads existing access fields off the property record (which
  // /api/properties/[id] now returns since the audit-11 fix routed
  // PropertyDetail through the API).
  const renderAccessTab = () => {
    const p = property as unknown as Record<string, unknown> | null;
    // 2026-05-26 audit-61 P2: only the property owner + platform
    // admin can see (and therefore edit) the real lock-box code.
    // The server already redacts key_safe_code on GET and now 403s
    // on PATCH from non-owners; hide the input on mobile too so a
    // manager doesn't see a blank box that begs them to type a
    // guess and silently fail.
    const canEditKeySafeCode =
      propertyRole === 'owner' || propertyRole === 'platform_admin';
    return (
      <>
        {caps.canManageTeam && (
          <TouchableOpacity
            accessibilityRole='button'
            style={ws.row}
            onPress={() => {
              setManageSection('people');
              setActiveTab('manage');
              scrollRef.current?.scrollTo({ y: 0, animated: false });
            }}
          >
            <Text style={ws.rowText}>Manage team access</Text>
            <Ionicons name='chevron-forward' size={18} color={me.ink2} />
          </TouchableOpacity>
        )}
        <PropertyAccessSection
          propertyId={propertyId}
          canEditKeySafeCode={canEditKeySafeCode}
          onAccessDenied={() => setAccessDenied(true)}
          initial={{
            access_mode:
              (p?.access_mode as
                'key_safe' | 'smart_lock' | 'in_person' | null | undefined) ??
              null,
            key_safe_code:
              (p?.key_safe_code as string | null | undefined) ?? null,
            access_notes:
              (p?.access_notes as string | null | undefined) ?? null,
            stopcock_location:
              (p?.stopcock_location as string | null | undefined) ?? null,
            gas_isolator_location:
              (p?.gas_isolator_location as string | null | undefined) ?? null,
            consumer_unit_location:
              (p?.consumer_unit_location as string | null | undefined) ?? null,
          }}
        />
      </>
    );
  };

  const renderMaintenanceTab = () => (
    <>
      <RecurringMaintenance
        key={user?.id + ':' + propertyId}
        propertyId={propertyId}
        editable={caps.canManageMaintenance}
        onAccessDenied={() => setAccessDenied(true)}
      />
      <TouchableOpacity
        style={ws.row}
        accessibilityRole='button'
        onPress={() => {
          setActiveTab('overview');
          setShowHistory(true);
          setJobFilter('open');
        }}
      >
        <Text style={ws.rowText}>Open jobs ({activeJobs.length})</Text>
        <Ionicons name='chevron-forward' size={20} color={me.brand2} />
      </TouchableOpacity>
    </>
  );

  const renderDocumentsTab = () => (
    <>
      <PropertySegments
        value={docsSection}
        onChange={setDocumentSection}
        options={[
          { value: 'certificates', label: 'Certificates' },
          ...(caps.canManageMaintenance
            ? [{ value: 'files' as const, label: 'Files' }]
            : []),
          { value: 'room-photos', label: 'Room photos' },
        ]}
      />
      {docsSection === 'certificates' && (
        <ComplianceCertificates propertyId={propertyId} />
      )}
      {docsSection === 'files' && caps.canManageMaintenance && (
        <PropertyFiles propertyId={propertyId} />
      )}
      {docsSection === 'room-photos' && (
        <RoomPhotoAlbums propertyId={propertyId} editable={caps.canEdit} />
      )}
    </>
  );

  const renderManageTab = () => (
    <>
      <PropertySegments
        value={manageSection}
        onChange={setManageSection}
        options={[
          { value: 'people', label: 'People' },
          { value: 'settings', label: 'Settings' },
        ]}
      />
      <PropertyPanel active={manageSection === 'people'}>
        {showPropertyTool(view, 'rental') && caps.canManageReporting && (
          <TenantReportingLinks propertyId={propertyId} />
        )}
        <Text style={styles.sectionTitle}>PEOPLE AND ACCESS</Text>
        {/* 2026-05-24 audit-30 P1: PropertyContacts surfaces the 4-role
          (tenant / keyholder / emergency / managing agent) collection
          that the web /landlord/contacts page writes to, so the
          mobile-managed property carries the same "who do I call
          when I arrive" list. TenantContacts remains for the
          tenant-invitation flow (account linkage).
          2026-05-26 audit-57 P2: gated on canManageContacts so a
          viewer-role team member doesn't see an editor whose actions
          all 403 server-side. */}
        {caps.canManageContacts && <PropertyContacts propertyId={propertyId} />}
        {showPropertyTool(view, 'rental') && caps.canManageContacts && (
          <TenantContacts propertyId={propertyId} />
        )}
        {caps.canManageTeam && <TeamAccess propertyId={propertyId} />}
      </PropertyPanel>
      {manageSection === 'settings' &&
        (caps.canEdit || caps.canRunAssessment || caps.canDelete) && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>ACTIONS</Text>
            {caps.canEdit && (
              <TouchableOpacity
                style={styles.actionRow}
                onPress={() =>
                  navigation.navigate('EditProperty', { propertyId })
                }
              >
                <View
                  style={[styles.actionIcon, { backgroundColor: me.brandSoft }]}
                >
                  <Ionicons name='create-outline' size={18} color={me.brand} />
                </View>
                <Text style={styles.actionText}>Edit Property</Text>
                <Ionicons name='chevron-forward' size={18} color={me.ink3} />
              </TouchableOpacity>
            )}
            {caps.canDelete && (
              <TouchableOpacity style={styles.actionRow} onPress={handleDelete}>
                <View
                  style={[styles.actionIcon, { backgroundColor: me.errBg }]}
                >
                  <Ionicons name='trash-outline' size={18} color={me.errFg} />
                </View>
                <Text style={[styles.actionText, { color: me.errFg }]}>
                  Delete Property
                </Text>
                <Ionicons name='chevron-forward' size={18} color={me.ink3} />
              </TouchableOpacity>
            )}
          </View>
        )}
    </>
  );

  const renderAssessmentsTab = () => (
    <View style={ws.card}>
      <Text style={styles.sectionTitle}>PROPERTY ASSESSMENTS</Text>
      <Text style={ws.rowText}>
        Capture visible damage with Mint AI or review saved assessments.
      </Text>
      {caps.canRunAssessment && (
        <TouchableOpacity
          style={styles.actionRow}
          accessibilityRole='button'
          onPress={() =>
            navigation.navigate('PropertyAssessment', {
              propertyId,
              propertyAddress: property.address,
            })
          }
        >
          <View style={[styles.actionIcon, { backgroundColor: me.warnBg }]}>
            <Ionicons name='videocam-outline' size={18} color={me.accent} />
          </View>
          <Text style={styles.actionText}>New assessment</Text>
          <Ionicons name='chevron-forward' size={18} color={me.ink3} />
        </TouchableOpacity>
      )}
      {caps.canRunAssessment && (
        <TouchableOpacity
          style={styles.actionRow}
          accessibilityRole='button'
          onPress={() =>
            navigation.navigate('AssessmentHistory', { propertyId })
          }
        >
          <View style={[styles.actionIcon, { backgroundColor: me.infoBg }]}>
            <Ionicons name='time-outline' size={18} color={me.infoFg} />
          </View>
          <Text style={styles.actionText}>Assessment history</Text>
          <Ionicons name='chevron-forward' size={18} color={me.ink3} />
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <Modal
        visible={roomsOpen}
        animationType='slide'
        onRequestClose={() => setRoomsOpen(false)}
      >
        <SafeAreaView style={styles.container}>
          <View style={styles.topBar}>
            <TouchableOpacity
              accessibilityRole='button'
              accessibilityLabel='Back to property'
              style={ws.iconButton}
              onPress={() => setRoomsOpen(false)}
            >
              <Ionicons name='arrow-back' size={24} color={me.ink} />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>Rooms</Text>
              <Text style={ws.heading}>
                {property.property_name || property.address}
              </Text>
            </View>
          </View>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps='handled'
          >
            <PropertyRoomsSection
              propertyId={propertyId}
              editable={property.owner_id === user?.id}
              onViewPhotos={() => {
                setRoomsOpen(false);
                setDocumentSection('room-photos');
                setActiveTab('documents');
              }}
            />
          </ScrollView>
        </SafeAreaView>
      </Modal>
      <StatusBar barStyle='dark-content' backgroundColor={me.bg} />
      {/* 2026-05-22 Mint Editorial v2: inline editorial header
          (slim back row with right-aligned favourite + edit icons,
          then eyebrow + serif "Property Details" headline +
          property address subtitle). Replaces the shared
          ScreenHeader so the screen reads as editorial paper
          rather than a phone-app navbar. */}
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => goBackSafe(navigation, 'Properties')}
          accessibilityRole='button'
          accessibilityLabel='Go back'
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name='arrow-back' size={20} color={me.ink} />
        </TouchableOpacity>
        <View style={styles.screenHeader}>
          <Text style={styles.eyebrow}>Property</Text>
          <Text style={styles.headline} accessibilityRole='header'>
            {property.property_name || 'Property Details'}
          </Text>
          {property?.address ? (
            <Text style={styles.headerSub} numberOfLines={1}>
              {property.address}
            </Text>
          ) : null}
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={() => favoriteMutation.mutate()}
            accessibilityLabel={
              isFavorite ? 'Remove from favorites' : 'Add to favorites'
            }
            style={styles.headerBtn}
          >
            <Ionicons
              name={isFavorite ? 'heart' : 'heart-outline'}
              size={22}
              color={isFavorite ? me.accent : me.ink2}
            />
          </TouchableOpacity>
          {caps.canEdit && (
            <TouchableOpacity
              onPress={() =>
                navigation.navigate('EditProperty', { propertyId })
              }
              accessibilityLabel='Edit property'
              style={styles.headerBtn}
            >
              <Ionicons name='create-outline' size={22} color={me.brand} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView
        ref={tabsRef}
        horizontal
        showsHorizontalScrollIndicator
        style={{ flexGrow: 0 }}
        contentContainerStyle={styles.tabRow}
      >
        {TABS.filter(
          (tab) =>
            (tab.key !== 'access' || caps.canEditAccess) &&
            (tab.key !== 'manage' || caps.canEdit) &&
            (tab.key !== 'assessments' || caps.canRunAssessment) &&
            (tab.key !== 'timeline' || propertyRole === 'owner')
        ).map((tab) => (
          <TouchableOpacity
            key={tab.key}
            onLayout={(event) => {
              offsets.current[tab.key] = event.nativeEvent.layout.x;
            }}
            accessibilityRole='tab'
            accessibilityState={{ selected: activeTab === tab.key }}
            style={[styles.tab, activeTab === tab.key && styles.tabActive]}
            onPress={() => {
              Keyboard.dismiss();
              setActiveTab(tab.key);
              tabsRef.current?.scrollTo({
                x: Math.max(0, (offsets.current[tab.key] ?? 0) - 32),
                animated: true,
              });
              scrollRef.current?.scrollTo({ y: 0, animated: false });
            }}
          >
            <Ionicons
              name={tab.icon}
              size={16}
              color={activeTab === tab.key ? me.brand : me.ink3}
            />
            <Text
              style={[
                styles.tabText,
                activeTab === tab.key && styles.tabTextActive,
              ]}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps='handled'
          keyboardDismissMode='on-drag'
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={me.brand}
              colors={[me.brand]}
            />
          }
        >
          {activeTab === 'overview' && <PropertyViewSwitcher />}
          {activeTab === 'overview' && renderOverviewTab()}
          {activeTab === 'access' && renderAccessTab()}
          {activeTab === 'maintenance' && renderMaintenanceTab()}
          {activeTab === 'tenancy' && (
            <TenancyInspections
              key={'tenancies:' + user?.id + ':' + propertyId}
              propertyId={propertyId}
            />
          )}
          {activeTab === 'documents' && renderDocumentsTab()}
          {activeTab === 'assessments' &&
            caps.canRunAssessment &&
            renderAssessmentsTab()}
          {activeTab === 'manage' && caps.canEdit && renderManageTab()}
          {activeTab === 'timeline' && propertyRole === 'owner' && user?.id && (
            <PropertyTimeline
              key={`${user.id}/${propertyId}`}
              accountId={user.id}
              propertyId={propertyId}
              openInspection={(reportId) =>
                navigation.navigate('PropertyInspection', {
                  propertyId,
                  reportId,
                })
              }
              openJob={(jobId) =>
                (navigation as ReturnType<typeof Object>).navigate('JobsTab', {
                  screen: 'JobDetails',
                  params: { jobId, returnToTab: 'ProfileTab' },
                })
              }
            />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default PropertyDetailScreen;
