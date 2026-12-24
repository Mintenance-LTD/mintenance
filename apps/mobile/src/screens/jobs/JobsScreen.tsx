import { PropertyChoice } from '../../components/properties/PropertyChoice';
import { SORT_TABS } from './types';
import { calculateDistance } from '../explore-map/viewmodels/discoverRowMapper';
import React, { useMemo, useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { JobsStackParamList } from '../../navigation/types';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../contexts/AuthContext';
import { JobService } from '../../services/JobService';
import { Job } from '@mintenance/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/queryClient';
import { ResponsiveContainer } from '../../components/responsive';
import { ExploreMapScreen } from '../explore-map/ExploreMapScreen';
import { ScreenErrorBoundary } from '../../components/ScreenErrorBoundary';
import { semanticBg } from '../../theme';
import { me } from '../../design-system/mint-editorial';

import type { SortMode, FilterStatus } from './types';
import { JobCard } from './JobCard';
import { JobsHeroHeader } from './JobsHeroHeader';
import { JobsFilterTabs } from './JobsFilterTabs';
import { JobsPropertyChips } from './JobsPropertyChips';
import { useJobPropertyFilter } from './useJobPropertyFilter';
import { useJobsListStats } from './useJobsListStats';
import { JobsEmptyState } from './JobsEmptyState';
import { useContractorJobActions } from '../../hooks/useContractorJobActions';
import { isActiveContractorJob } from '../../utils/jobActivity';

const JobsScreen: React.FC<{
  route?: { params?: JobsStackParamList['JobsList'] };
}> = ({ route }) => {
  const postedId = route?.params?.postedId;
  const listRef = React.useRef<FlatList<Job>>(null);
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const navigation =
    useNavigation<NativeStackNavigationProp<JobsStackParamList>>();
  const queryClient = useQueryClient();

  const [sortMode, setSortMode] = useState<SortMode>('for_you');
  const [selectedFilter, setSelectedFilter] = useState<FilterStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(new Set());

  const isContractor = user?.role === 'contractor';

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchQuery), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const savedKey = user?.id ? 'saved_jobs:' + user.id : null;
  useEffect(() => {
    setSavedJobIds(new Set());
    if (!savedKey) return;
    let active = true;
    AsyncStorage.getItem(savedKey)
      .then((v) => {
        if (active && v) setSavedJobIds(new Set(JSON.parse(v) as string[]));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [savedKey]);

  const toggleSave = useCallback(
    async (jobId: string) => {
      if (!savedKey) return;
      setSavedJobIds((prev) => {
        const next = new Set(prev);
        if (next.has(jobId)) next.delete(jobId);
        else next.add(jobId);
        AsyncStorage.setItem(savedKey, JSON.stringify([...next])).catch(
          () => {}
        );
        return next;
      });
    },
    [savedKey]
  );

  const {
    data: allJobs = [],
    isError,
    error: queryError,
    isFetching,
    isPending,
    refetch,
  } = useQuery<Job[]>({
    // 2026-05-20 audit fix: align the read-side cache key with what
    // useQueries' job-create mutations invalidate (queryKeys.jobs.all
    // = ['jobs']). The old `['jobs', user?.id, user?.role]` key never
    // matched the all-invalidation, so a newly posted job didn't
    // appear in this list until a manual refetch.
    queryKey:
      user?.role === 'homeowner'
        ? queryKeys.jobs.list(`homeowner:${user.id}`)
        : queryKeys.jobs.list(`contractor:${user?.id ?? 'unknown'}`),
    queryFn: async () => {
      // 2026-04-30 audit P1: replace `user!.id` / `user!.role` with an
      // explicit guard. `enabled: !!user` already prevents this from
      // firing without a user, but a refactor that drops the gate
      // shouldn't be able to crash the app.
      if (!user) throw new Error('Not signed in');
      if (user.role === 'homeowner') {
        return JobService.getJobsByHomeowner(user.id);
      }
      return JobService.getJobsByUser(user.id, 'contractor');
    },
    enabled: !!user,
  });

  // -- Filter counts (homeowner) --
  // -- Contractor: fetch jobs with pending bids --
  const { data: bidPendingJobs = [] } = useQuery<Job[]>({
    queryKey: ['contractorBidJobs', user?.id],
    queryFn: async () => {
      if (!user) throw new Error('Not signed in');
      const { BidService } = await import('../../services/BidService');
      const bids = await BidService.getBidsByContractor(user.id);
      const pendingBids = bids.filter((b) => b.status === 'pending');
      // audit-77 P1: API embeds the relation as `bid.jobs`.
      const jobs = pendingBids
        .map((b) => b.jobs ?? b.job)
        .filter((j): j is NonNullable<typeof j> => !!j) as unknown as Job[];
      return jobs.filter(
        (j) => !j.archived_at && (j.status === 'posted' || j.status === 'open')
      );
    },
    enabled: !!user && isContractor,
  });

  const { stats, filterCounts } = useJobsListStats(
    allJobs,
    bidPendingJobs,
    isContractor
  );
  const { data: contractorJobs } = useContractorJobActions(
    isContractor ? user?.id : undefined
  );
  const contractorJobsById = useMemo(
    () => new Map(contractorJobs?.map((job) => [job.id, job])),
    [contractorJobs]
  );

  // -- Sort & filter --
  const { propertyFilter, setPropertyFilter, jobProperties, byProperty } =
    useJobPropertyFilter(allJobs);

  useEffect(() => {
    if (!postedId) return;
    setSearchQuery('');
    setDebouncedQuery('');
    setSelectedFilter('all');
    setPropertyFilter('all');
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [postedId, setPropertyFilter]);

  const originLat = user?.latitude,
    originLng = user?.longitude;
  const canSortByDistance =
    Number.isFinite(originLat) &&
    Number.isFinite(originLng) &&
    allJobs.some(
      (j) => Number.isFinite(j.latitude) && Number.isFinite(j.longitude)
    );
  const filteredJobs = useMemo(() => {
    // Property first, so the status tabs and search then narrow within the
    // chosen house rather than fighting it.
    let data = byProperty([...allJobs]);

    // Filter by status tab
    if (selectedFilter === 'bid' && isContractor) {
      // byProperty again, not raw: assigning bidPendingJobs directly would
      // silently drop the property filter on this one tab.
      data = byProperty(bidPendingJobs);
    } else if (selectedFilter === 'active' && isContractor) {
      data = data.filter(isActiveContractorJob);
    } else if (selectedFilter !== 'all') {
      data = data.filter(
        (j) =>
          j.status === selectedFilter &&
          (selectedFilter === 'completed' || !j.archived_at)
      );
    }

    if (debouncedQuery.trim()) {
      const q = debouncedQuery.trim().toLowerCase();
      // 2026-05-23 audit: live `jobs.description` is NOT NULL, but the
      // mobile cache layer + offline transforms can produce partial
      // records (e.g. an outbox draft, or a row dehydrated by an older
      // offline-store schema). Without null-guards, a single such record
      // crashes the whole search filter and the list goes blank. Every
      // text comparison is now guarded.
      data = data.filter((j) => {
        const title = typeof j.title === 'string' ? j.title.toLowerCase() : '';
        const description =
          typeof j.description === 'string' ? j.description.toLowerCase() : '';
        const location =
          typeof j.location === 'string' ? j.location.toLowerCase() : '';
        return (
          title.includes(q) ||
          description.includes(q) ||
          location.includes(q) ||
          (typeof j.id === 'string' &&
            ('#' + j.id.slice(0, 6).toLowerCase()).includes(q)) ||
          (typeof j.category === 'string' &&
            j.category.toLowerCase().includes(q))
        );
      });
    }

    if (isContractor) {
      switch (sortMode) {
        case 'highest_pay':
          // 2026-05-22 audit C1: Postgres NUMERIC arrives as a string
          // from supabase-js; subtracting strings silently produces
          // NaN and the sort order goes random. Reuse the `toNum`
          // pattern from the stats memo above.
          {
            const toBudget = (j: Job): number => {
              const raw = j.budget ?? j.budget_min ?? 0;
              const n = typeof raw === 'number' ? raw : Number(raw);
              return Number.isFinite(n) ? n : 0;
            };
            data.sort((a, b) => toBudget(b) - toBudget(a));
          }
          break;
        case 'newest':
          data.sort(
            (a, b) =>
              new Date(b.created_at || b.createdAt || 0).getTime() -
              new Date(a.created_at || a.createdAt || 0).getTime()
          );
          break;
        case 'nearest': {
          const distance = (j: Job) =>
            originLat != null &&
            originLng != null &&
            j.latitude != null &&
            j.longitude != null
              ? calculateDistance(originLat, originLng, j.latitude, j.longitude)
              : Infinity;
          data.sort((a, b) => distance(a) - distance(b));
          break;
        }
        case 'for_you':
        default:
          data.sort(
            (a, b) =>
              Number(isActiveContractorJob(b)) -
                Number(isActiveContractorJob(a)) ||
              new Date(b.created_at || b.createdAt || 0).getTime() -
                new Date(a.created_at || a.createdAt || 0).getTime()
          );
          break;
      }
    } else {
      data.sort((a, b) => {
        if (
          postedId &&
          a.id !== b.id &&
          (a.id === postedId || b.id === postedId)
        )
          return a.id === postedId ? -1 : 1;
        const statusOrder: Record<string, number> = {
          in_progress: 0,
          assigned: 1,
          posted: 2,
          completed: 3,
        };
        const aOrder = statusOrder[a.status] ?? 4;
        const bOrder = statusOrder[b.status] ?? 4;
        if (aOrder !== bOrder) return aOrder - bOrder;
        return (
          new Date(b.created_at || b.createdAt || 0).getTime() -
          new Date(a.created_at || a.createdAt || 0).getTime()
        );
      });
    }

    return data;
    // 2026-05-26 audit-66 P2: bidPendingJobs added — was missing.
  }, [
    allJobs,
    postedId,
    bidPendingJobs,
    selectedFilter,
    debouncedQuery,
    sortMode,
    isContractor,
    byProperty,
    originLat,
    originLng,
  ]);

  const onRefresh = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
    // audit-66 P2: also invalidate contractor pending-bids.
    if (isContractor && user?.id) {
      queryClient.invalidateQueries({
        queryKey: ['contractorBidJobs', user.id],
      });
    }
  };

  const handleAddJob = useCallback(() => {
    navigation.getParent?.()?.navigate('Modal', { screen: 'ServiceRequest' });
  }, [navigation]);

  // 2026-05-02 audit follow-up (98% readiness step 7): the bidJobIds
  // useMemo previously sat AFTER the `sortMode === 'map'` early return
  // below, so it ran on some renders and not others — a Rules-of-Hooks
  // violation. Hoisted up here so it fires on every render. Cheap to
  // compute (set construction over a small array) so this has no
  // perf impact on the map path.
  const bidJobIds = useMemo(
    () => new Set(bidPendingJobs.map((j) => j.id)),
    [bidPendingJobs]
  );

  // -- Map view (wrapped in error boundary) --
  if (sortMode === 'map' && isContractor) {
    return (
      <ScreenErrorBoundary
        screenName='ExploreMap'
        fallbackComponent={(_error, retry) => (
          <View
            style={{
              flex: 1,
              justifyContent: 'center',
              alignItems: 'center',
              padding: 40,
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: '700', marginBottom: 8 }}>
              Map unavailable
            </Text>
            <Text
              style={{
                fontSize: 14,
                color: '#717171',
                textAlign: 'center',
                marginBottom: 20,
              }}
            >
              The map view encountered an error. Try again or switch to list
              view.
            </Text>
            <TouchableOpacity
              onPress={retry}
              style={{
                backgroundColor: '#0D9488',
                paddingHorizontal: 24,
                paddingVertical: 12,
                borderRadius: 12,
                marginBottom: 10,
              }}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Retry</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setSortMode('for_you')}>
              <Text style={{ color: '#0D9488', fontWeight: '600' }}>
                Back to List
              </Text>
            </TouchableOpacity>
          </View>
        )}
      >
        <ExploreMapScreen onBackToList={() => setSortMode('for_you')} />
      </ScreenErrorBoundary>
    );
  }

  // bidJobIds memo lives above the early-return block — see comment.

  // -- Render job card --
  const renderItem = ({ item }: { item: Job }) => (
    <JobCard
      item={item}
      saved={savedJobIds.has(item.id)}
      onPress={() => navigation.navigate('JobDetails', { jobId: item.id })}
      onSave={() => toggleSave(item.id)}
      onBid={() => navigation.navigate('BidSubmission', { jobId: item.id })}
      bidCount={item.bids?.length}
      isContractor={isContractor}
      hasUserBid={selectedFilter === 'bid' || bidJobIds.has(item.id)}
      contractorJob={contractorJobsById.get(item.id)}
    />
  );

  // -- Header component (rendered inside FlatList) --
  const ListHeader = (
    <View>
      <JobsHeroHeader
        insetTop={0}
        loading={isPending || (isFetching && !allJobs.length)}
        failed={isError}
        isContractor={isContractor}
        stats={stats}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onAddJob={handleAddJob}
        sortControl={
          isContractor ? (
            <PropertyChoice
              label='Sort your jobs'
              value={sortMode}
              options={SORT_TABS.filter(
                (t) => t.key !== 'nearest' || canSortByDistance
              ).map((t) => ({
                value: t.key,
                label:
                  t.key === 'for_you'
                    ? 'Active first'
                    : t.key === 'map'
                      ? 'Find work on map'
                      : t.key === 'nearest'
                        ? 'Near base'
                        : t.label,
              }))}
              onChange={(mode) => setSortMode(mode as SortMode)}
            />
          ) : null
        }
      />

      {/* Error banner */}
      {isError && (
        <View
          style={[styles.errorBanner, { backgroundColor: semanticBg.error }]}
        >
          <Ionicons name='alert-circle' size={18} color={me.errFg} />
          <Text style={styles.errorText}>
            {queryError instanceof Error
              ? queryError.message
              : 'Failed to load jobs'}
          </Text>
          <TouchableOpacity
            onPress={() => refetch()}
            accessibilityRole='button'
          >
            <Text style={styles.retryLinkText}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      <JobsFilterTabs
        isContractor={isContractor}
        sortMode={sortMode}
        selectedFilter={selectedFilter}
        filterCounts={filterCounts}
        onSortModeChange={setSortMode}
        onFilterChange={setSelectedFilter}
      />

      <JobsPropertyChips
        properties={jobProperties}
        selected={propertyFilter}
        onSelect={setPropertyFilter}
      />

      {(selectedFilter !== 'all' ||
        propertyFilter !== 'all' ||
        !!debouncedQuery.trim()) && (
        <View style={styles.resultsRow}>
          <Text style={styles.resultsText}>
            {filteredJobs.length} {filteredJobs.length === 1 ? 'job' : 'jobs'}
            {debouncedQuery ? ` for "${debouncedQuery}"` : ''}
          </Text>
        </View>
      )}
    </View>
  );

  return (
    <View style={[styles.mainContainer, { paddingTop: insets.top }]}>
      <StatusBar barStyle='dark-content' />
      <ResponsiveContainer
        maxWidth={{ mobile: undefined, tablet: 768, desktop: 1200 }}
        padding={{ mobile: 0, tablet: 16, desktop: 24 }}
        style={styles.container}
        testID='jobs-screen'
      >
        <FlatList
          testID='jobs-list'
          ref={listRef}
          data={filteredJobs}
          initialNumToRender={4}
          maxToRenderPerBatch={4}
          windowSize={5}
          renderItem={renderItem}
          keyExtractor={(it) => it.id}
          contentContainerStyle={styles.listContainer}
          ListHeaderComponent={ListHeader}
          ListEmptyComponent={
            isError ? null : isPending || (isFetching && !allJobs.length) ? (
              <Text style={{ padding: 24 }}>Loading your jobs…</Text>
            ) : (
              <JobsEmptyState
                isContractor={isContractor}
                selectedFilter={selectedFilter}
                hasFilters={
                  !!searchQuery.trim() ||
                  propertyFilter !== 'all' ||
                  selectedFilter !== 'all'
                }
                onClearSearch={() => {
                  setSearchQuery('');
                  setDebouncedQuery('');
                  setPropertyFilter('all');
                  setSelectedFilter('all');
                }}
                onSortModeChange={setSortMode}
                onAddJob={
                  isContractor
                    ? () => navigation.getParent()?.navigate('AddTab')
                    : handleAddJob
                }
              />
            )
          }
          refreshControl={
            <RefreshControl
              refreshing={isFetching && !!allJobs.length}
              onRefresh={onRefresh}
              tintColor={me.brand}
              colors={[me.brand]}
              progressViewOffset={0}
            />
          }
          showsVerticalScrollIndicator={false}
        />
      </ResponsiveContainer>
    </View>
  );
};

const styles = StyleSheet.create({
  mainContainer: { flex: 1, backgroundColor: me.bg2 },
  container: { flex: 1 },
  listContainer: { paddingBottom: 24 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    gap: 8,
  },
  errorText: { flex: 1, fontSize: 14, color: me.errFg },
  retryLinkText: {
    fontSize: 14,
    fontWeight: '600',
    color: me.ink,
  },
  resultsRow: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
  },
  resultsText: {
    fontSize: 13,
    color: me.ink2,
    fontWeight: '500',
  },
});

export default JobsScreen;
