import { StreetScene } from '../../components/shared/StreetScene';
import { AgencyHome } from './agency/AgencyHome';
import { HomeJourneyCard } from './components/HomeJourneyCard';
import { PropertyViewSwitcher } from '../../components/properties/PropertyViewSwitcher';
import { isActiveJob } from '../../utils/jobActivity';
import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  ScrollView,
  RefreshControl,
  Image,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FadeIn, SlideIn } from '../../components/animations/primitives';
import { useNavigation, NavigationProp } from '@react-navigation/native';
import { useAuth } from '../../contexts/AuthContext';
import { Ionicons } from '@expo/vector-icons';
import { JobService } from '../../services/JobService';
import { BidService } from '../../services/BidService';
import { NotificationService } from '../../services/NotificationService';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApiClient } from '../../utils/mobileApiClient';

import { DashboardRetry } from './components/DashboardRetry';
import { goToTab } from '../../navigation/hooks';
import { RecentJobs } from './RecentJobs';
import { BidsReceived } from './BidsReceived';
import { me } from '../../design-system/mint-editorial';
import { styles } from './homeownerDashboardStyles';
import { DashboardProfileMenu } from './components/DashboardProfileMenu';
import { DashboardAppointmentsSection } from './components/DashboardAppointmentsSection';
import { ReferralCard } from './components/ReferralCard';
import { LandlordPayerJobsCard } from './components/LandlordPayerJobsCard';
import { HomeHealthCtaCard } from './components/HomeHealthCtaCard';
import { GettingStartedCard } from '../../components/onboarding/GettingStartedCard';
import { FinishSetupCard } from './components/FinishSetupCard';
import { PushPermissionRecoveryBanner } from '../../components/onboarding/PushPermissionRecoveryBanner';

// Metro resolves bundled image assets through a static require.

const appIcon = require('../../../assets/logo-mark.png');

export const HomeownerDashboard: React.FC = () => {
  const { user, session } = useAuth();
  if (!user?.id || user.role !== 'homeowner' || !session)
    return <PersonalDashboard />;
  return (
    <AgencyHome key={user.id} userId={user.id} session={session}>
      <PersonalDashboard />
    </AgencyHome>
  );
};

const PersonalDashboard: React.FC = () => {
  const { user, signOut } = useAuth();
  const navigation =
    useNavigation<NavigationProp<Record<string, object | undefined>>>();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 350;
  const stackTiles = width / fontScale < 310;
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showExtras, setShowExtras] = useState(false);

  // Jobs query
  const {
    data: jobsData,
    isLoading: jobsLoading,
    isError: jobsError,
    isFetching,
    refetch: refetchJobs,
  } = useQuery({
    queryKey: ['homeownerJobs', user?.id],
    queryFn: () => {
      if (!user) throw new Error('Not signed in');
      return JobService.getUserJobs(user.id);
    },
    enabled: !!user,
  });

  const homeownerJobs = jobsData || [];
  const bidJobIds = homeownerJobs
    .filter(
      (j) =>
        !j?.archived_at && (j?.status === 'posted' || j?.status === 'assigned')
    )
    .map((j) => j?.id)
    .filter(Boolean) as string[];

  // Bids query
  const {
    data: recentBids = [],
    isLoading: bidsLoading,
    isError: bidsError,
    isFetching: bidsFetching,
    refetch: refetchBids,
  } = useQuery({
    queryKey: ['homeownerBids', user?.id, bidJobIds.slice(0, 10).join(',')],
    queryFn: async () => {
      const bids = await BidService.getBidsByJobs(
        bidJobIds.slice(0, 10),
        'pending'
      );
      return bids.slice(0, 5).map((b) => ({
        id: b.id,
        contractorName:
          [b.contractor?.first_name, b.contractor?.last_name]
            .filter(Boolean)
            .join(' ')
            .trim() || 'Contractor',
        jobTitle: b.job?.title || 'Untitled job',
        amount: b.amount,
        status: b.status,
        jobId: b.job_id,
      }));
    },
    enabled: !!user && bidJobIds.length > 0,
  });

  // Unread notifications
  const { data: unreadCount = 0 } = useQuery({
    queryKey: ['unreadNotifications', user?.id],
    queryFn: () => {
      if (!user) throw new Error('Not signed in');
      return NotificationService.getUnreadCount(user.id);
    },
    enabled: !!user,
    refetchInterval: 30000,
  });

  // Appointments
  const {
    data: appointments,
    isError: appointmentsError,
    isFetching: appointmentsFetching,
    refetch: refetchAppointments,
  } = useQuery({
    queryKey: ['appointments', user?.id],
    queryFn: async () => {
      if (!user) throw new Error('Not signed in');
      const response = await mobileApiClient.get<{
        appointments?: {
          id: string;
          title?: string | null;
          date?: string | null;
          time?: string | null;
          contractor?: { name?: string | null };
        }[];
      }>('/api/appointments?limit=10');
      const rows = response.appointments ?? [];
      return rows.map((r) => {
        const contractor = r.contractor;
        const name = contractor?.name?.trim() ?? '';
        return {
          id: r.id,
          title: r.title || '',
          date: r.date || '',
          time: r.time || '',
          contractor: name ? { name } : undefined,
        };
      });
    },
    enabled: !!user,
  });

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ['homeownerJobs', user?.id] });
    queryClient.invalidateQueries({
      queryKey: ['homeownerBids'],
      exact: false,
    });
    queryClient.invalidateQueries({
      queryKey: ['unreadNotifications', user?.id],
    });
    queryClient.invalidateQueries({ queryKey: ['appointments', user?.id] });
  };

  const openJobsList = () => {
    navigation.navigate('JobsTab', { screen: 'JobsList' });
  };

  if (jobsError && !jobsData) {
    return (
      <View style={styles.errorContainer}>
        <View style={styles.errorIconWrap}>
          <Ionicons name='alert-circle-outline' size={32} color={me.errFg} />
        </View>
        <Text style={styles.errorText}>Failed to load dashboard</Text>
        <TouchableOpacity
          style={styles.retryButton}
          accessibilityRole='button'
          accessibilityLabel='Retry loading dashboard'
          onPress={() => refetchJobs()}
        >
          <Text style={styles.retryButtonText}>Try Again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const userName = user?.first_name || user?.firstName || 'there';
  const userInitial = (userName[0] ?? 't').toUpperCase();
  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const activeJobsCount = homeownerJobs.filter(isActiveJob).length;
  const normalGreeting = (
    <>
      <View
        style={[styles.street, compact && styles.streetSmall]}
        pointerEvents='none'
      >
        <StreetScene />
      </View>
      <View style={{ width: compact ? '70%' : '60%' }}>
        <Text style={styles.greetingCaption}>
          {greeting}, {userName}
        </Text>
        <Text
          testID='dashboard-heading'
          style={[
            styles.greetingTitle,
            width < 370 && { fontSize: 25, lineHeight: 30 },
          ]}
          accessibilityRole='header'
        >
          Home, taken care of.
        </Text>
        <Text style={styles.greetingSubtitle}>
          {jobsLoading
            ? 'Loading your projects…'
            : activeJobsCount > 0
              ? `You have ${activeJobsCount} active project${activeJobsCount !== 1 ? 's' : ''}.`
              : 'Ready to get something fixed?'}
        </Text>
      </View>
    </>
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <StatusBar
        translucent
        backgroundColor='transparent'
        barStyle='dark-content'
      />

      <DashboardProfileMenu
        visible={showProfileMenu}
        onClose={() => setShowProfileMenu(false)}
        insetsTop={insets.top}
        onSignOut={signOut}
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        testID='home-scroll-view'
        refreshControl={
          <RefreshControl
            refreshing={!!(isFetching || bidsFetching || appointmentsFetching)}
            onRefresh={handleRefresh}
            tintColor={me.brand}
            colors={[me.brand]}
          />
        }
      >
        {/* Slim top bar — no gradient. The Mint Editorial v2 spec
            (mobile-screens.jsx HomeHO) drops the heavy brand
            gradient in favour of a quiet, paper-feeling header so
            the editorial greeting carries the screen. */}
        <View style={[styles.topBar, { paddingTop: 8 }]}>
          <TouchableOpacity
            style={[styles.brandButton, { flexShrink: 1 }]}
            onPress={() => goToTab(navigation, 'HomeTab')}
            accessibilityRole='button'
            accessibilityLabel='Mintenance home'
          >
            <Image source={appIcon} style={styles.brandIcon} />
            <Text
              style={styles.brandText}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              Mintenance
            </Text>
          </TouchableOpacity>

          <View style={styles.rightActions}>
            <TouchableOpacity
              style={styles.notificationButton}
              onPress={() =>
                navigation.navigate('Modal', {
                  screen: 'Notifications',
                })
              }
              accessibilityRole='button'
              accessibilityLabel='Notifications'
              accessibilityValue={
                unreadCount ? { text: `${unreadCount} unread` } : undefined
              }
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name='notifications-outline' size={22} color={me.ink} />
              {unreadCount > 0 && (
                <View style={styles.notificationBadge}>
                  <Text style={styles.notificationBadgeText}>
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.profileButton}
              onPress={() => setShowProfileMenu(true)}
              accessibilityRole='button'
              accessibilityLabel='Open quick menu'
            >
              <View style={styles.profileAvatar}>
                <Text style={styles.profileAvatarText}>{userInitial}</Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {jobsError && <DashboardRetry section='jobs' onRetry={refetchJobs} />}
        <FadeIn duration={280}>
          <View style={styles.greetingBlock}>
            {user?.id && activeJobsCount > 0 ? (
              <HomeJourneyCard
                key={user.id}
                greeting={`${greeting}, ${userName}`}
                compact={compact}
                onOpen={(jobId) =>
                  navigation.navigate('JobsTab', {
                    screen: 'JobDetails',
                    params: { jobId, returnToTab: 'HomeTab' },
                  })
                }
              >
                {normalGreeting}
              </HomeJourneyCard>
            ) : (
              normalGreeting
            )}
          </View>
          <View style={[styles.fastRow, stackTiles && styles.stacked]}>
            <TouchableOpacity
              style={styles.emergencyPill}
              onPress={() =>
                navigation.navigate('Modal', { screen: 'EmergencyJob' })
              }
              accessibilityRole='button'
              accessibilityLabel='Post an emergency job'
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name='warning-outline' size={19} color={me.errFg} />
              <Text style={styles.emergencyPillText}>Emergency job</Text>
            </TouchableOpacity>

            {/* AI damage check — entry point for the single-photo Mint AI
                assessment modal. The screen existed since the Mint AI v2
                rollout but had no navigation path (2026-06-11 audit P1). */}
            <TouchableOpacity
              style={styles.aiCheckPill}
              onPress={() =>
                navigation.navigate('Modal', { screen: 'AIAssessment' })
              }
              accessibilityRole='button'
              accessibilityLabel='Run an AI damage check from a photo'
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name='scan-outline' size={19} color={me.brand} />
              <Text style={styles.aiCheckPillText}>AI photo check</Text>
            </TouchableOpacity>
          </View>
        </FadeIn>

        {/* Quick post. Each tile
            opens the Post Job flow with the category preselected. */}
        <SlideIn direction='up' distance={16} duration={400} delay={100}>
          <View style={styles.quickPostSection}>
            <Text style={styles.sectionEyebrow}>Quick post</Text>
            <View style={styles.quickPostGrid}>
              {(
                [
                  {
                    id: 'plumbing',
                    bg: '#E1F0FF',
                    color: '#2063AB',
                    icon: 'water-outline',
                    label: 'Plumbing',
                  },
                  {
                    id: 'electrical',
                    bg: me.warnBg,
                    color: me.warnFg,
                    icon: 'flash-outline',
                    label: 'Electrical',
                  },
                  {
                    id: 'painting',
                    bg: '#EFE6FC',
                    color: '#7143AD',
                    icon: 'color-palette-outline',
                    label: 'Painting',
                  },
                  {
                    id: 'gardening',
                    bg: me.brandSoft,
                    color: me.brand2,
                    icon: 'leaf-outline',
                    label: 'Garden',
                  },
                ] as {
                  id: string;
                  bg: string;
                  color: string;
                  icon: keyof typeof Ionicons.glyphMap;
                  label: string;
                }[]
              ).map((trade) => (
                <TouchableOpacity
                  key={trade.id}
                  style={[
                    styles.quickPostTile,
                    compact && styles.compactTile,
                    stackTiles && styles.wideTile,
                  ]}
                  onPress={() =>
                    navigation.navigate('JobsTab', {
                      screen: 'JobPosting',
                      params: { presetCategory: trade.id },
                    })
                  }
                  accessibilityRole='button'
                  accessibilityLabel={`Post ${trade.id === 'electrical' ? 'an' : 'a'} ${trade.label.toLowerCase()} job`}
                  activeOpacity={0.85}
                >
                  <View
                    style={[
                      styles.quickPostIconWrap,
                      { backgroundColor: trade.bg },
                    ]}
                  >
                    <Ionicons name={trade.icon} size={23} color={trade.color} />
                  </View>
                  <Text style={styles.quickPostLabel}>{trade.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </SlideIn>

        <PropertyViewSwitcher showPropertyManagerQuotes />
        <View style={styles.mainContent}>
          {bidsError && <DashboardRetry section='bids' onRetry={refetchBids} />}
          <FadeIn duration={400} delay={400}>
            {(!bidsError || recentBids.length > 0) && (
              <BidsReceived
                isLoading={bidsLoading}
                bids={recentBids}
                onViewAllPress={openJobsList}
                onReviewPress={(bidId) => {
                  const bid = recentBids.find((b) => b.id === bidId);
                  if (bid?.jobId) {
                    navigation.navigate('JobsTab', {
                      screen: 'BidReview',
                      params: { jobId: bid.jobId },
                    });
                  }
                }}
              />
            )}
          </FadeIn>

          {/* Phase 1.3 — Finish-setup checklist. Self-hides when done. */}
          <FadeIn duration={400} delay={380}>
            <GettingStartedCard />
            <FinishSetupCard />
          </FadeIn>

          {/* Audit P1 (2026-05-10) — recovery banner for the cohort that
              denied the iOS push dialog (their one-shot is burned, so the
              soft-ask modal can't re-prompt). Self-hides unless the OS
              status is 'denied' AND the user hasn't dismissed within 30
              days. Mounted here on the homeowner dashboard for the
              biggest possible recovery surface; contractor-side pairing
              can mount the same component when convenient. */}
          <PushPermissionRecoveryBanner />

          {/* Appointments */}
          {appointmentsError && (
            <DashboardRetry
              section='appointments'
              onRetry={refetchAppointments}
            />
          )}
          {(!appointmentsError || appointments) && (
            <DashboardAppointmentsSection appointments={appointments} />
          )}

          {/* Deferred #4 — landlord inbound payer card (self-hides when empty) */}
          <FadeIn duration={400} delay={420}>
            <LandlordPayerJobsCard />
          </FadeIn>

          {/* Recent Jobs */}
          <FadeIn duration={400} delay={500}>
            <RecentJobs
              isLoading={jobsLoading}
              jobs={homeownerJobs}
              onViewAllPress={openJobsList}
              onJobPress={(jobId) =>
                navigation.navigate('JobsTab', {
                  screen: 'JobDetails',
                  params: { jobId, returnToTab: 'HomeTab' },
                })
              }
            />
          </FadeIn>
          <TouchableOpacity
            onPress={() => setShowExtras((value) => !value)}
            accessibilityRole='button'
            accessibilityState={{ expanded: showExtras }}
            style={{ paddingVertical: 16 }}
          >
            <Text style={{ color: me.brand, fontWeight: '600' }}>
              {showExtras ? 'Hide extras' : 'Home care plans & referrals'}
            </Text>
          </TouchableOpacity>
          {showExtras && (
            <View>
              {/* R5 deferred #6 — Home Health subscribe CTA (self-hides when active) */}
              <FadeIn duration={400} delay={430}>
                <HomeHealthCtaCard />
              </FadeIn>

              {/* R7 #8 neighbour referral */}
              <FadeIn duration={400} delay={450}>
                <ReferralCard />
              </FadeIn>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
};
