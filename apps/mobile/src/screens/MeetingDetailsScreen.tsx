import { useIsFocused } from '@react-navigation/native';
/**
 * MeetingDetailsScreen — meeting info, map + live tracking,
 * contractor travel controls, action buttons, and updates timeline.
 *
 * Was a 664-line monolith. Split 2026-05-09 (AUDIT_PUNCH_LIST P2 #44g)
 * into shared utilities (`meeting-details/utils.ts`), Alert/Linking
 * action handlers (`meeting-details/actions.ts`), and 6 leaf
 * components under `meeting-details/components/`. Public behaviour
 * preserved.
 */

import { ErrorView } from '../components/shared/ErrorView';
import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import type { ContractorMeeting, MeetingUpdate } from '@mintenance/types';

import { styles } from './meetingDetailsStyles';
import { useJobTravelTracking } from '../hooks/useJobTravelTracking';
import { useAuth } from '../contexts/AuthContext';
import { MeetingService } from '../services/MeetingService';
import type { ContractorLocation } from '../services/meeting/types';
import { logger } from '../utils/logger';
import { me } from '../design-system/mint-editorial';

import { calculateDistanceKm } from './meeting-details/utils';
import {
  callParticipant,
  cancelMeeting,
  messageParticipant,
  rescheduleMeeting,
} from './meeting-details/actions';
import type { MapRegion } from './meeting-details/components/MapPlaceholder';
import { MeetingInfoCard } from './meeting-details/components/MeetingInfoCard';
import { LocationMapSection } from './meeting-details/components/LocationMapSection';
import { TravelTrackingPanel } from './meeting-details/components/TravelTrackingPanel';
import { MeetingActionsRow } from './meeting-details/components/MeetingActionsRow';
import { UpdatesTimeline } from './meeting-details/components/UpdatesTimeline';

interface Props {
  route: { params: { meetingId: string } };
  navigation: {
    goBack: () => void;
    getParent?: () =>
      { popTo?: (name: string, params: object) => void } | undefined;
    addListener?: (name: 'focus', handler: () => void) => () => void;
    navigate: (screen: string, params?: Record<string, unknown>) => void;
  };
}

const MeetingDetailsScreen: React.FC<Props> = ({ route, navigation }) => {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { meetingId } = route.params;
  const asContractor = user?.role === 'contractor';

  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [meeting, setMeeting] = useState<ContractorMeeting | null>(null);
  const [contractorLocation, setContractorLocation] =
    useState<ContractorLocation | null>(null);

  const [updates, setUpdates] = useState<MeetingUpdate[]>([]);
  const [region, setRegion] = useState<MapRegion | null>(null);

  const locationSubscription = useRef<{ unsubscribe: () => void } | null>(null);
  const meetingSubscription = useRef<{ unsubscribe: () => void } | null>(null);

  const isVisible = useIsFocused();
  const travelTracking = useJobTravelTracking({
    isVisible,
    meetingId,
    jobId: meeting?.job_id,
    destination:
      meeting?.latitude && meeting?.longitude
        ? { latitude: meeting.latitude, longitude: meeting.longitude }
        : { latitude: 0, longitude: 0 },
    onLocationUpdate: (location) => {
      setContractorLocation({
        id: 'tracking',
        contractorId: meeting?.contractor_id || '',
        latitude: location.latitude,
        longitude: location.longitude,
        accuracy: 10,
        timestamp: location.timestamp,
        isActive: true,
        meetingId,
      });
    },
    onArrival: () => {
      Alert.alert(
        'Arrived',
        'You have been marked as arrived at the meeting location'
      );
    },
  });

  useEffect(
    () => navigation.addListener?.('focus', () => setRetry((n) => n + 1)),
    [navigation]
  );
  useEffect(() => {
    if (user?.role === 'homeowner') {
      const target = {
        screen: 'JobsTab',
        params: {
          screen: 'VisitDetails',
          params: { appointmentId: meetingId },
          initial: false,
        },
      };
      const root = navigation.getParent?.();
      if (root?.popTo) root.popTo('Main', target);
      else navigation.navigate('Main', target);
      return;
    }
    let active = true;
    setMeeting(null);
    setUpdates([]);
    setContractorLocation(null);
    const initializeScreen = async () => {
      try {
        setLoading(true);

        const meetingData = await MeetingService.getMeetingById(meetingId);
        if (!active || !meetingData) return;
        setMeeting(meetingData);
        setLoading(false);

        setRegion({
          latitude: meetingData.latitude ?? 0,
          longitude: meetingData.longitude ?? 0,
          latitudeDelta: 0.01,
          longitudeDelta: 0.01,
        });

        // 2026-05-27 audit-78 P2: pass meeting.job_id so the homeowner
        // read passes the API's `job_id` gate; without it the route
        // 403's homeowners before any live ping is read.
        const contractorLoc = await MeetingService.getContractorLocation(
          meetingData.contractor_id,
          meetingData.job_id ? { jobId: meetingData.job_id } : undefined
        );
        if (!active) return;
        setContractorLocation(contractorLoc);

        const meetingUpdates =
          await MeetingService.getMeetingUpdates(meetingId);
        if (!active) return;
        setUpdates(meetingUpdates);

        // Real-time subscriptions
        locationSubscription.current =
          MeetingService.subscribeToContractorLocation(
            meetingData.contractor_id,
            (location) => {
              if (active && location) setContractorLocation(location);
            },
            meetingData.job_id ? { jobId: meetingData.job_id } : undefined
          );
        meetingSubscription.current = MeetingService.subscribeToMeetingUpdates(
          meetingId,
          (updatedMeeting) => {
            if (active && updatedMeeting) setMeeting(updatedMeeting);
          }
        );
      } catch (error) {
        logger.error('Error initializing meeting details:', error);
      } finally {
        if (active) setLoading(false);
      }
    };

    initializeScreen();

    return () => {
      active = false;
      locationSubscription.current?.unsubscribe();
      meetingSubscription.current?.unsubscribe();
    };
  }, [meetingId, retry, user?.role, navigation]);

  if (!loading && !meeting)
    return (
      <ErrorView
        message="We couldn't load this meeting."
        onRetry={() => setRetry((n) => n + 1)}
        onBack={() => navigation.goBack()}
      />
    );
  if (loading || !meeting) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size='large' color={me.ink} />
        <Text style={styles.loadingText}>Loading meeting details...</Text>
      </View>
    );
  }

  const distanceKm =
    contractorLocation && meeting.latitude && meeting.longitude
      ? calculateDistanceKm(
          {
            latitude: contractorLocation.latitude,
            longitude: contractorLocation.longitude,
          },
          { latitude: meeting.latitude, longitude: meeting.longitude }
        )
      : null;

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <TouchableOpacity
          accessibilityRole='button'
          accessibilityLabel='Go back'
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name='arrow-back' size={24} color={me.ink} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Meeting Details</Text>
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <MeetingInfoCard meeting={meeting} asContractor={asContractor} />

        <LocationMapSection
          meeting={meeting}
          region={region}
          contractorLocation={contractorLocation}
          distanceKm={distanceKm}
          etaMinutes={travelTracking.eta}
        />

        {asContractor &&
          !!meeting.job_id &&
          !!(meeting.latitude || meeting.longitude) &&
          (travelTracking.isTracking ||
            ['scheduled', 'confirmed', 'rescheduled', 'in_progress'].includes(
              meeting.status
            )) && <TravelTrackingPanel travel={travelTracking} />}

        <MeetingActionsRow
          canChange={
            asContractor &&
            ['scheduled', 'confirmed', 'rescheduled', 'pending'].includes(
              meeting.status
            )
          }
          canMessage={!!meeting.job_id}
          canCall={
            !!(asContractor
              ? meeting.homeowner?.phone
              : meeting.contractor?.phone)
          }
          onCall={() => callParticipant(meeting, asContractor)}
          onMessage={() =>
            messageParticipant(meeting, navigation, asContractor)
          }
          onReschedule={() => rescheduleMeeting(meeting, meetingId, navigation)}
          onCancel={() =>
            cancelMeeting({
              meetingId,
              userId: user?.id || '',
              onCancelled: () => navigation.goBack(),
            })
          }
        />

        <UpdatesTimeline updates={updates} />
      </ScrollView>
    </View>
  );
};

export default MeetingDetailsScreen;
