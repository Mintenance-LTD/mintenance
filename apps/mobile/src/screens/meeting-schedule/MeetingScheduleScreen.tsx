/**
 * MeetingScheduleScreen Container
 *
 * Main container for meeting scheduling with date/time and location.
 *
 * @filesize Target: <100 lines
 * @compliance MVVM - Thin container
 */

import React from 'react';
import {
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  Text,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { me } from '../../design-system/mint-editorial';
import { ScreenHeader, LoadingSpinner } from '../../components/shared';
import { useMeetingScheduleViewModel } from './viewmodels/MeetingScheduleViewModel';
import {
  MeetingHeader,
  DateTimeSelector,
  MeetingTypeSelector,
  LocationPicker,
  ScheduleActions,
} from './components';
import type { User, Job } from '@mintenance/types';

interface Props {
  route: {
    params: {
      contractorId: string;
      rescheduleMeetingId?: string;
      jobId?: string;
      contractor?: User;
      job?: Job;
    };
  };
  navigation: { goBack: () => void };
}

export const MeetingScheduleScreen: React.FC<Props> = ({
  route,
  navigation,
}) => {
  const params = route.params ?? {};
  const moving = params.rescheduleMeetingId;
  const { contractorId = '', jobId, contractor, job } = params;

  const viewModel = useMeetingScheduleViewModel(
    contractorId,
    jobId ?? '',
    contractor,
    job,
    moving,
    () => navigation.goBack()
  );

  if (viewModel.loading) {
    return <LoadingSpinner message='Scheduling meeting...' />;
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: me.bg2 }]}>
      <ScreenHeader
        title={moving ? 'Reschedule meeting' : 'Schedule Meeting'}
        onBackPress={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          style={styles.scrollView}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps='handled'
        >
          {(contractor || job) && (
            <MeetingHeader hideTitle contractor={contractor} job={job} />
          )}

          <DateTimeSelector
            selectedDate={viewModel.selectedDate}
            selectedTime={viewModel.selectedTime}
            showDatePicker={viewModel.showDatePicker}
            showTimePicker={viewModel.showTimePicker}
            onDateChange={viewModel.setSelectedDate}
            onTimeChange={viewModel.setSelectedTime}
            onShowDatePicker={viewModel.setShowDatePicker}
            onShowTimePicker={viewModel.setShowTimePicker}
          />

          {moving ? (
            <Text
              style={{
                color: me.ink2,
                fontSize: 15,
                lineHeight: 22,
                marginBottom: 16,
              }}
            >
              Choose a new start time. The duration and location will stay the
              same.
            </Text>
          ) : (
            <>
              <MeetingTypeSelector
                meetingTypes={viewModel.meetingTypes}
                selectedType={viewModel.meetingType}
                duration={viewModel.duration}
                onTypeSelect={viewModel.setMeetingType}
                onDurationChange={viewModel.setDuration}
              />

              <LocationPicker
                location={viewModel.location}
                locationStatus={viewModel.locationStatus}
                onRetry={viewModel.initializeLocation}
              />
            </>
          )}

          <View
            style={[styles.notesContainer, { backgroundColor: me.surface }]}
          >
            <Text style={[styles.notesLabel, { color: me.ink3 }]}>
              {moving
                ? 'Reason for changing (optional)'
                : 'Additional Notes (Optional)'}
            </Text>
            <TextInput
              style={[
                styles.notesInput,
                {
                  backgroundColor: me.bg2,
                  color: me.ink,
                },
              ]}
              value={viewModel.notes}
              onChangeText={viewModel.setNotes}
              placeholder={
                moving
                  ? 'Why is the meeting moving?'
                  : 'Add any additional details about the meeting...'
              }
              placeholderTextColor={me.ink3}
              multiline
              numberOfLines={4}
              textAlignVertical='top'
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <ScheduleActions
        rescheduling={!!moving}
        loading={viewModel.loading}
        onSchedule={viewModel.scheduleMeeting}
        onCancel={() => navigation.goBack()}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
    paddingHorizontal: 16,
  },
  notesContainer: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    ...me.shadow.card,
  },
  notesLabel: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  notesInput: {
    borderRadius: 12,
    padding: 14,
    fontSize: 15,
    minHeight: 100,
  },
});
