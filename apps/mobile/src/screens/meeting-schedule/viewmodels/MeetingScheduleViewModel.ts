/**
 * MeetingSchedule ViewModel
 *
 * Business logic for meeting scheduling.
 * Handles date/time selection, location services, and meeting creation.
 *
 * @filesize Target: <150 lines
 * @compliance MVVM - Business logic only
 */

import { useRef, useState, useEffect, useCallback } from 'react';
import { Alert } from 'react-native';
import * as Location from 'expo-location';
import { logger } from '../../../utils/logger';
import { useAuth } from '../../../contexts/AuthContext';
import { MeetingService } from '../../../services/MeetingService';
import type { LocationData, User, Job } from '@mintenance/types';

export type MeetingType = 'site_visit' | 'consultation' | 'work_session';

export interface MeetingTypeOption {
  id: MeetingType;
  name: string;
  description: string;
  icon: string;
  estimatedDuration: number;
}

interface MeetingScheduleState {
  loading: boolean;
  selectedDate: Date;
  selectedTime: Date;
  showDatePicker: boolean;
  showTimePicker: boolean;
  meetingType: MeetingType;
  duration: number;
  location: LocationData | null;
  notes: string;
  locationStatus: 'loading' | 'success' | 'error';
  meetingTypes: MeetingTypeOption[];
}

interface MeetingScheduleActions {
  setSelectedDate: (date: Date) => void;
  setSelectedTime: (time: Date) => void;
  setShowDatePicker: (show: boolean) => void;
  setShowTimePicker: (show: boolean) => void;
  setMeetingType: (type: MeetingType) => void;
  setDuration: (duration: number) => void;
  setNotes: (notes: string) => void;
  initializeLocation: () => Promise<void>;
  scheduleMeeting: () => Promise<void>;
  goBack: () => void;
}

interface MeetingScheduleViewModel
  extends MeetingScheduleState, MeetingScheduleActions {}

/**
 * Custom hook providing Meeting Schedule screen logic
 */
export const useMeetingScheduleViewModel = (
  contractorId: string,
  jobId: string,
  _contractor?: User,
  _job?: Job,
  rescheduleMeetingId?: string,
  onSaved?: () => void
): MeetingScheduleViewModel => {
  const { user } = useAuth();

  const [loading, setLoading] = useState(false);
  const saving = useRef(false);
  const [selectedDate, setSelectedDate] = useState(
    () => new Date(Date.now() + 3600000)
  );
  const [selectedTime, setSelectedTime] = useState(selectedDate);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [meetingType, setMeetingType] = useState<MeetingType>('site_visit');
  const [duration, setDuration] = useState(60);
  const [location, setLocation] = useState<LocationData | null>(null);
  const [notes, setNotes] = useState('');
  const [locationStatus, setLocationStatus] = useState<
    'loading' | 'success' | 'error'
  >('loading');

  const meetingTypes: MeetingTypeOption[] = [
    {
      id: 'site_visit',
      name: 'Site Visit',
      description: 'Contractor visits to assess the work',
      icon: 'home-outline',
      estimatedDuration: 60,
    },
    {
      id: 'consultation',
      name: 'Consultation',
      description: 'Discuss project details and requirements',
      icon: 'chatbubbles-outline',
      estimatedDuration: 30,
    },
    {
      id: 'work_session',
      name: 'Work Session',
      description: 'Actual work or installation session',
      icon: 'construct-outline',
      estimatedDuration: 120,
    },
  ];

  const initializeLocation = useCallback(async () => {
    try {
      setLocationStatus('loading');
      const { status } = await Location.requestForegroundPermissionsAsync();

      if (status !== 'granted') {
        setLocationStatus('error');
        Alert.alert(
          'Permission Required',
          'Location permission is needed to schedule meetings.',
          [{ text: 'OK' }]
        );
        return;
      }

      const locationResult = await Location.getCurrentPositionAsync({});
      const reverseGeocode = await Location.reverseGeocodeAsync({
        latitude: locationResult.coords.latitude,
        longitude: locationResult.coords.longitude,
      });

      const address = reverseGeocode[0]
        ? `${reverseGeocode[0].streetNumber || ''} ${reverseGeocode[0].street || ''}, ${reverseGeocode[0].city || ''}`
        : 'Current Location';

      setLocation({
        latitude: locationResult.coords.latitude,
        longitude: locationResult.coords.longitude,
      } as LocationData);
      setLocationStatus('success');
    } catch (error) {
      logger.error('Error getting location:', error);
      setLocationStatus('error');
      Alert.alert('Error', 'Failed to get your location. Please try again.');
    }
  }, []);

  const scheduleMeeting = useCallback(async () => {
    if (saving.current) return;
    if (!user || (!rescheduleMeetingId && !location)) {
      Alert.alert('Error', 'Missing required information to schedule meeting.');
      return;
    }

    saving.current = true;
    setLoading(true);
    try {
      // Combine date + time into a single ISO datetime
      const combined = new Date(selectedDate);
      combined.setHours(
        selectedTime.getHours(),
        selectedTime.getMinutes(),
        0,
        0
      );

      if (
        !Number.isFinite(combined.getTime()) ||
        combined.getTime() <= Date.now()
      ) {
        Alert.alert(
          'Choose a later time',
          'Select a future date and time for this meeting.'
        );
        return;
      }
      if (rescheduleMeetingId) {
        await MeetingService.rescheduleMeeting(
          rescheduleMeetingId,
          combined.toISOString(),
          user.id,
          notes.trim() || undefined
        );
        Alert.alert(
          'Meeting rescheduled',
          'The new date and time have been saved.'
        );
        onSaved?.();
        return;
      }
      if (!location) return;
      await MeetingService.createMeeting({
        jobId,
        homeownerId: user.id,
        contractorId,
        scheduledDateTime: combined.toISOString(),
        meetingType,
        location,
        duration,
        notes,
      });
      Alert.alert('Success', 'Meeting scheduled successfully!');
      onSaved?.();
      logger.info('Meeting scheduled', { contractorId, jobId, meetingType });
    } catch (error) {
      logger.error('Failed to schedule meeting:', error);
      Alert.alert(
        'Error',
        rescheduleMeetingId
          ? 'We could not move this meeting. Check the current time and try again.'
          : 'Failed to schedule meeting. Please try again.'
      );
    } finally {
      saving.current = false;
      setLoading(false);
    }
  }, [
    user,
    location,
    contractorId,
    jobId,
    meetingType,
    selectedDate,
    selectedTime,
    rescheduleMeetingId,
    onSaved,
    duration,
    notes,
  ]);

  const goBack = useCallback(() => {
    logger.info('Navigating back from MeetingSchedule');
  }, []);

  useEffect(() => {
    if (!rescheduleMeetingId) void initializeLocation();
  }, [initializeLocation, rescheduleMeetingId]);

  return {
    // State
    loading,
    selectedDate,
    selectedTime,
    showDatePicker,
    showTimePicker,
    meetingType,
    duration,
    location,
    notes,
    locationStatus,
    meetingTypes,

    // Actions
    setSelectedDate,
    setSelectedTime,
    setShowDatePicker,
    setShowTimePicker,
    setMeetingType,
    setDuration,
    setNotes,
    initializeLocation,
    scheduleMeeting,
    goBack,
  };
};
