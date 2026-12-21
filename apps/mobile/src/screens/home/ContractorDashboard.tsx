/**
 * ContractorDashboard — Mint Editorial v2 (2026-05-22, from
 * `.design-bundle/.../redesign-v2/mobile-screens.jsx` HomeC).
 *
 * Drops the full-bleed brand-gradient hero in favour of a quiet
 * paper-feeling header: slim top bar + caption (date) + serif
 * greeting. The Today / Hot leads / Quick actions / Schedule
 * sub-component stack stays intact since each one carries real
 * data wiring.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  Image,
  Modal,
  AppState,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FadeIn, SlideIn } from '../../components/animations/primitives';
import { useNavigation, NavigationProp } from '@react-navigation/native';
import { useAuth } from '../../contexts/AuthContext';
import { useContractorJobActions } from '../../hooks/useContractorJobActions';
import { UserService } from '../../services/UserService';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FullScreenLoading } from '../../components/LoadingSpinner';
import type { HeaderMenuItem } from '../../components/navigation/NavigationHeader';
import { QuickActions } from './QuickActions';
import { DashboardRetry } from './components/DashboardRetry';
import { TodayRow } from './components/TodayRow';
import { ScheduleSection } from './ScheduleSection';
import { GettingStartedCard } from '../../components/onboarding/GettingStartedCard';
import { FinishSetupCard } from './components/FinishSetupCard';
import { ContractorBadgesCard } from './components/ContractorBadgesCard';
import { NextUpCard } from './components/NextUpCard';
import { AgencyPrivateWorkShortcut } from './components/AgencyPrivateWorkShortcut';
import { HotLeadsRail } from './components/HotLeadsRail';
import { styles } from './contractorDashboardStyles';
import { NotificationService } from '../../services/NotificationService';
import { me } from '../../design-system/mint-editorial';
import { goToTab } from '../../navigation/hooks';

const appIcon = require('../../../assets/logo-mark.png');

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

// Mint Editorial v2: caption shows the date in the spec's format
// (e.g. "Tuesday, 14 May"). Locale-aware via toLocaleDateString.
function getCaptionDate(): string {
  return new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

export const ContractorDashboard: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const navigation =
    useNavigation<NavigationProp<Record<string, object | undefined>>>();
  const queryClient = useQueryClient();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [showTools, setShowTools] = useState(false);

  const {
    data: contractorStats = null,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['contractorStats', user?.id],
    queryFn: () => {
      if (!user) throw new Error('Not signed in');
      return UserService.getContractorStats(user.id);
    },
    enabled: !!user && user.role === 'contractor',
  });

  const { data: unreadCount = 0 } = useQuery({
    queryKey: ['unreadNotifications', user?.id],
    queryFn: () => {
      if (!user) throw new Error('Not signed in');
      return NotificationService.getUnreadCount(user.id);
    },
    enabled: !!user,
    refetchInterval: 30000,
  });
  const {
    data: activeContractorJobs,
    isError: actionsError,
    isFetching: actionsFetching,
    refetch: refetchActions,
  } = useContractorJobActions(
    user?.role === 'contractor' ? user.id : undefined
  );
  const [now, setNow] = useState(() => Date.now());
  React.useEffect(() => {
    const updateTime = () => setNow(Date.now());
    const timer = setInterval(updateTime, 60_000);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') updateTime();
    });
    return () => {
      clearInterval(timer);
      listener.remove();
    };
  }, []);
  const next = contractorStats?.todaysJobs?.some(
    (job) => job.startsAt !== undefined
  )
    ? contractorStats.todaysJobs.find(
        (job) =>
          job.status !== 'in_progress' &&
          job.startsAt !== undefined &&
          job.startsAt >= now
      )
    : contractorStats?.nextAppointment;
  const disputedJobs =
    activeContractorJobs?.filter(
      (job) => job.contractor_action?.kind === 'dispute'
    ) ?? [];

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ['contractorStats', user?.id] });
    queryClient.invalidateQueries({
      queryKey: ['unreadNotifications', user?.id],
    });
    queryClient.invalidateQueries({
      queryKey: ['contractor-bids', 'pending', user?.id],
    });
    if (user?.role === 'contractor') void refetchActions?.();
  };

  const openJobsList = () => {
    navigation.navigate('JobsTab', { screen: 'JobsList' });
  };

  // 2026-05-27 audit-77 P1: "Browse Jobs" / "Find New Jobs" CTAs
  // previously routed to JobsTab → JobsList which is the
  // contractor-OWNED / assigned-jobs list (JobsScreen calls
  // JobService.getJobsByUser, not the discover marketplace). The
  // canonical contractor Find Jobs surface is the AddTab map at
  // AppNavigator.tsx:129 (centre-button on the tab bar fans into
  // SafeExploreMapScreen for contractors). Route both CTAs there
  // so the dashboard verbs match what the app actually does.
  const openFindJobs = () => {
    navigation.navigate('AddTab' as never);
  };

  const openMeetingSchedule = () => {
    navigation.navigate('BusinessTab', { screen: 'Calendar' });
  };

  const openJobDetails = (jobId: string) => {
    navigation.navigate('JobsTab', {
      screen: 'JobDetails',
      params: { jobId, returnToTab: 'HomeTab' },
    });
  };

  const userInitials = [user?.first_name, user?.last_name]
    .map((part) => part?.trim()[0])
    .join('')
    .toUpperCase();
  const businessName =
    user?.company_name ||
    (user?.first_name
      ? `${user.first_name}${user.last_name ? ' ' + user.last_name : ''}`
      : 'Contractor');

  const menuItems: HeaderMenuItem[] = [
    {
      label: 'Browse Jobs',
      subtitle: 'View your jobs and bids',
      icon: 'search',
      iconColor: me.brand,
      iconBg: me.brandSoft,
      onPress: openJobsList,
    },
    {
      label: 'Inbox',
      subtitle: 'Messages & updates',
      icon: 'mail',
      iconColor: '#3B82F6',
      iconBg: '#DBEAFE',
      onPress: () =>
        navigation.navigate('MessagingTab', { screen: 'MessagesList' }),
    },
    {
      label: 'Quotes',
      subtitle: 'Build & send estimates',
      icon: 'document-text',
      iconColor: '#8B5CF6',
      iconBg: '#EDE9FE',
      onPress: () =>
        navigation.navigate('BusinessTab', { screen: 'QuoteBuilder' }),
    },
    {
      label: 'Invoices',
      subtitle: 'Manage billing',
      icon: 'receipt',
      iconColor: me.accent,
      iconBg: me.warnBg,
      onPress: () =>
        navigation.navigate('BusinessTab', { screen: 'InvoiceManagement' }),
    },
    {
      label: 'Expenses',
      subtitle: 'Track costs',
      icon: 'wallet',
      iconColor: me.errFg,
      iconBg: me.errBg,
      onPress: () => navigation.navigate('BusinessTab', { screen: 'Expenses' }),
    },
    {
      label: 'Calendar',
      subtitle: 'Schedule & plan',
      icon: 'calendar',
      iconColor: '#06B6D4',
      iconBg: '#CFFAFE',
      onPress: () => navigation.navigate('BusinessTab', { screen: 'Calendar' }),
    },
    {
      label: 'Profile & Settings',
      subtitle: 'Edit your account',
      icon: 'person-circle',
      iconColor: me.ink2,
      iconBg: me.bg2,
      onPress: () => goToTab(navigation, 'ProfileTab'),
    },
  ];

  const handleItemPress = (item: HeaderMenuItem) => {
    setDropdownOpen(false);
    item.onPress();
  };

  if (isLoading) {
    return <FullScreenLoading message='Loading dashboard...' />;
  }

  if (isError && !contractorStats) {
    return (
      <View style={styles.errorContainer}>
        <View style={[styles.errorIconWrap, { backgroundColor: me.errBg }]}>
          <Ionicons name='alert-circle-outline' size={32} color={me.errFg} />
        </View>
        <Text style={styles.errorText}>Failed to load dashboard</Text>
        <TouchableOpacity
          style={styles.retryButton}
          onPress={() => refetch()}
          accessibilityRole='button'
          accessibilityLabel='Retry loading dashboard'
        >
          <Text style={styles.retryButtonText}>Try Again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Editorial v2: light status-bar content now that the hero is
          no longer a dark gradient. */}
      <StatusBar
        translucent
        backgroundColor='transparent'
        barStyle='dark-content'
      />
      <ScrollView
        testID='home-scroll-view'
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isFetching || !!actionsFetching}
            onRefresh={handleRefresh}
            tintColor={me.brand}
            colors={[me.brand]}
          />
        }
      >
        {/* Slim top bar — no gradient, paper background. */}
        <View style={[styles.topBar, { paddingTop: 8 }]}>
          <View style={styles.brandRow}>
            <Image source={appIcon} style={styles.brandIcon} />
            <Text style={styles.brandText}>Mintenance</Text>
          </View>
          <View style={styles.headerRight}>
            <TouchableOpacity
              style={styles.headerIconBtn}
              onPress={() =>
                navigation
                  .getParent?.()
                  ?.navigate('Modal', { screen: 'Notifications' })
              }
              accessibilityRole='button'
              accessibilityLabel='Notifications'
              accessibilityValue={
                unreadCount ? { text: `${unreadCount} unread` } : undefined
              }
            >
              <Ionicons name='notifications-outline' size={22} color={me.ink} />
              {unreadCount > 0 && (
                <View style={styles.notifBadge}>
                  <Text style={styles.notifBadgeText}>
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.avatarButton}
              onPress={() => setDropdownOpen(true)}
              accessibilityRole='button'
              accessibilityLabel='Open profile menu'
            >
              {userInitials ? (
                <Text style={styles.avatarText}>{userInitials}</Text>
              ) : (
                <Ionicons name='person-outline' size={20} color={me.onBrand} />
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Editorial greeting — caption (date) + serif headline */}
        <FadeIn duration={400}>
          <View style={styles.greetingBlock}>
            <Text style={styles.greetingCaption}>{getCaptionDate()}</Text>
            <Text
              testID='dashboard-heading'
              style={styles.greetingTitle}
              accessibilityRole='header'
              numberOfLines={2}
            >
              {getTimeGreeting()}
              {user?.first_name?.trim() ? ', ' + user.first_name.trim() : ''}
            </Text>
          </View>
        </FadeIn>

        {isError && <DashboardRetry section='job totals' onRetry={refetch} />}
        {actionsError && (
          <DashboardRetry section='job actions' onRetry={refetchActions} />
        )}
        <TodayRow
          stats={contractorStats}
          onSchedule={openMeetingSchedule}
          onJobs={openJobsList}
        />

        {/* Content below hero */}
        <View style={styles.content}>
          <FadeIn duration={400}>
            <NextUpCard
              key={next?.jobId}
              next={next ?? null}
              onOpenJob={openJobDetails}
              onMessage={
                next?.homeownerId
                  ? (jobId) =>
                      navigation.navigate('MessagingTab', {
                        screen: 'Messaging',
                        initial: false,
                        params: {
                          conversationId: jobId,
                          jobTitle: next.type,
                          recipientId: next.homeownerId,
                          recipientName: next.client,
                        },
                      })
                  : undefined
              }
            />
          </FadeIn>

          {disputedJobs.map((job) => (
            <TouchableOpacity
              key={job.id}
              accessibilityRole='button'
              style={{
                padding: 16,
                gap: 5,
                marginBottom: 18,
                borderRadius: 16,
                backgroundColor: me.warnBg,
              }}
              onPress={() =>
                job.contractor_action?.escrowId
                  ? navigation.navigate('JobsTab', {
                      screen: 'DisputeDetails',
                      params: {
                        escrowId: job.contractor_action.escrowId,
                        returnToTab: 'HomeTab',
                      },
                    })
                  : openJobDetails(job.id)
              }
            >
              <Text style={{ fontWeight: '700', color: me.ink }}>
                {job.title}
              </Text>
              <Text style={{ color: me.warnFg }}>
                Dispute under review · payment paused
              </Text>
              <Text
                style={{ color: me.forest, fontWeight: '700', marginTop: 4 }}
              >
                {job.contractor_action?.escrowId ? 'View dispute' : 'View job'}
              </Text>
            </TouchableOpacity>
          ))}
          <SlideIn direction='up' distance={20} duration={400} delay={80}>
            <ScheduleSection
              stats={contractorStats}
              upcomingJobs={(contractorStats?.todaysJobs || []).map((job) => ({
                id: job.jobId,
                title: `${job.type} — ${job.client}`,
                time: job.time,
                status:
                  job.status === 'in_progress'
                    ? 'In progress'
                    : job.startsAt !== undefined && job.startsAt < now
                      ? 'Earlier today'
                      : 'Upcoming',
              }))}
              onViewAllPress={openMeetingSchedule}
              onJobDetailsPress={openJobDetails}
              onFindJobsPress={openFindJobs}
            />
          </SlideIn>

          {user?.role === 'contractor' && (
            <AgencyPrivateWorkShortcut viewer='contractor' />
          )}
          <FadeIn duration={400} delay={120}>
            <HotLeadsRail
              contractorId={user?.id}
              onOpenJob={openJobDetails}
              onSeeAll={() =>
                navigation.navigate('JobsTab', { screen: 'JobsList' })
              }
            />
          </FadeIn>

          {/* Phase 1.3 — Finish-setup checklist. Self-hides when done. */}
          <FadeIn duration={400} delay={200}>
            <GettingStartedCard />
            <FinishSetupCard />
          </FadeIn>

          {/* Phase 3 — earned trust-badge ladder (self-hides on probe failure). */}
          <FadeIn duration={400} delay={250}>
            <ContractorBadgesCard />
          </FadeIn>

          <TouchableOpacity
            onPress={() => setShowTools((value) => !value)}
            accessibilityRole='button'
            accessibilityState={{ expanded: showTools }}
            style={{ paddingVertical: 16 }}
          >
            <Text style={{ color: me.brand, fontWeight: '600' }}>
              {showTools ? 'Hide business tools' : 'Business tools'}
            </Text>
          </TouchableOpacity>
          {showTools && (
            <View>
              <FadeIn duration={400}>
                <QuickActions
                  onBrowseJobsPress={openFindJobs}
                  onInboxPress={() =>
                    navigation.navigate('MessagingTab', {
                      screen: 'MessagesList',
                    })
                  }
                  onQuotesPress={() =>
                    navigation.navigate('BusinessTab', {
                      screen: 'QuoteBuilder',
                    })
                  }
                  onInvoicesPress={() =>
                    navigation.navigate('BusinessTab', {
                      screen: 'InvoiceManagement',
                    })
                  }
                  onExpensesPress={() =>
                    navigation.navigate('BusinessTab', { screen: 'Expenses' })
                  }
                  onCalendarPress={() =>
                    navigation.navigate('BusinessTab', { screen: 'Calendar' })
                  }
                  onCRMPress={() =>
                    navigation.navigate('BusinessTab', {
                      screen: 'CRMDashboard',
                    })
                  }
                  onFinancePress={() =>
                    navigation.navigate('BusinessTab', {
                      screen: 'FinanceDashboard',
                    })
                  }
                  onTimeTrackingPress={() =>
                    navigation.navigate('BusinessTab', {
                      screen: 'TimeTracking',
                    })
                  }
                  onReportingPress={() =>
                    navigation.navigate('BusinessTab', { screen: 'Reporting' })
                  }
                />
              </FadeIn>
            </View>
          )}
          <View style={styles.bottomSpacer} />
        </View>
      </ScrollView>

      {/* Dropdown modal */}
      <Modal
        visible={dropdownOpen}
        transparent
        animationType='fade'
        onRequestClose={() => setDropdownOpen(false)}
      >
        <TouchableOpacity
          style={styles.backdrop}
          activeOpacity={1}
          onPress={() => setDropdownOpen(false)}
        />
        <View style={[styles.dropdownCard, { top: insets.top + 62 }]}>
          <View style={styles.dropdownHeader}>
            <View style={styles.dropdownAvatar}>
              <Text style={styles.dropdownAvatarText}>
                {userInitials || '?'}
              </Text>
            </View>
            <View style={styles.dropdownUserInfo}>
              <Text style={styles.dropdownUserName} numberOfLines={1}>
                {businessName}
              </Text>
              <Text style={styles.dropdownUserRole}>Contractor</Text>
            </View>
          </View>
          <View style={styles.dropdownDivider} />
          <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
            {menuItems.map((item, index) => (
              <TouchableOpacity
                key={item.label}
                style={[
                  styles.dropdownItem,
                  index === menuItems.length - 1 && styles.dropdownItemLast,
                ]}
                onPress={() => handleItemPress(item)}
                activeOpacity={0.7}
              >
                <View
                  style={[
                    styles.dropdownItemIcon,
                    { backgroundColor: item.iconBg },
                  ]}
                >
                  <Ionicons name={item.icon} size={17} color={item.iconColor} />
                </View>
                <View style={styles.dropdownItemText}>
                  <Text style={styles.dropdownItemLabel}>{item.label}</Text>
                  {item.subtitle && (
                    <Text style={styles.dropdownItemSubtitle}>
                      {item.subtitle}
                    </Text>
                  )}
                </View>
                <Ionicons name='chevron-forward' size={14} color={me.ink3} />
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
};
