import { jobSubmission } from '../../utils/jobSubmission';
/**
 * QuickJobPostScreen — "Post a Quick Job" page.
 *
 * Mirrors the web app's /jobs/quick-create page:
 *   - Property card (pre-filled from search bar)
 *   - Common Repairs template grid
 *   - Title + description form
 *   - Budget range selector
 *   - Urgency selector
 *   - Submit button
 *
 * Was a 787-line monolith. Split 2026-05-09 (AUDIT_PUNCH_LIST P2 #44b)
 * into typed templates (`quick-job-post/templates.ts`), a submission
 * pipeline (`quick-job-post/submitQuickJob.ts`), shared styles
 * (`quick-job-post/styles.ts`), and 7 leaf components under
 * `quick-job-post/components/`. Public behaviour preserved.
 */

import React, { useState, useCallback, useRef } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { ModalStackParamList } from '../../navigation/types';
import {
  StackActions,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../contexts/AuthContext';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { me } from '../../design-system/mint-editorial';
import { queryKeys } from '../../lib/queryClient';

import { styles } from './quick-job-post/theme/styles';
import {
  urgencyToCanonical,
  normalizeJobCategory,
  type RepairTemplate,
  type QuickJobRouteParams,
} from './quick-job-post/theme/templates';
import { submitQuickJob } from './quick-job-post/submitQuickJob';
import { usePhoneVerificationGate } from '../../hooks/usePhoneVerificationGate';
import { PhoneVerificationModal } from '../../components/verification/PhoneVerificationModal';
import { PhoneVerificationBanner } from '../../components/verification/PhoneVerificationBanner';
import { QuickJobHeader } from './quick-job-post/components/QuickJobHeader';
import { PropertyBanner } from './quick-job-post/components/PropertyBanner';
import { RepairTemplateGrid } from './quick-job-post/components/RepairTemplateGrid';
import { IssueDescription } from './quick-job-post/components/IssueDescription';
import { UrgencyGrid } from './quick-job-post/components/UrgencyGrid';
import { SubmitFooter } from './quick-job-post/components/SubmitFooter';
import { RoomScopePicker } from './components/RoomScopePicker';

export const QuickJobPostScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation =
    useNavigation<
      NativeStackNavigationProp<ModalStackParamList, 'QuickJobPost'>
    >();
  const route = useRoute();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const params = route.params as
    (QuickJobRouteParams & { postedId?: string }) | undefined;
  const initialCategory = params?.category ?? '';

  // Pre-fill from QuickJobModal selections (WHERE/WHEN/WHAT)
  const categoryLabel = initialCategory
    ? initialCategory === 'hvac'
      ? 'HVAC'
      : initialCategory.charAt(0).toUpperCase() + initialCategory.slice(1)
    : '';
  const initialTitle = categoryLabel ? `${categoryLabel} issue` : '';
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState('');
  const [urgency, setUrgency] = useState(params?.urgency || 'this_week');
  const [category, setCategory] = useState(initialCategory);
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null);
  const posting = useRef(false);
  const submission = useRef(jobSubmission<Record<string, never>>());
  const [submitting, setSubmitting] = useState(false);
  // Property Rooms Slice 1 — optional room scope.
  const [roomIds, setRoomIds] = useState<string[]>([]);
  const phoneVerification = usePhoneVerificationGate();

  const allowExit = useUnsavedChanges(
    title !== initialTitle ||
      !!description ||
      roomIds.length > 0 ||
      urgency !== (params?.urgency || 'this_week') ||
      category !== initialCategory
  );

  const openCreatedJob = useCallback(
    (jobId: string) => {
      navigation.getParent()?.dispatch(
        StackActions.popTo('Main', {
          screen: 'JobsTab',
          params: { screen: 'JobDetails', params: { jobId, justPosted: true } },
        })
      );
    },
    [navigation]
  );
  React.useEffect(() => {
    if (params?.postedId) {
      allowExit();
      openCreatedJob(params.postedId);
    }
  }, [params?.postedId, openCreatedJob, allowExit]);
  const handleTemplateSelect = useCallback(
    (template: RepairTemplate) => {
      const apply = () => {
        setSelectedTemplate(template.id);
        setTitle(template.title);
        setDescription(template.description);
        setCategory(template.category);
        if (template.category === 'emergency') setUrgency('today');
      };
      if (description.trim() || title !== initialTitle) {
        Alert.alert(
          'Replace job details?',
          'This template will replace the title and description you entered.',
          [
            { text: 'Keep editing', style: 'cancel' },
            { text: 'Use template', onPress: apply },
          ]
        );
      } else apply();
    },
    [description, title, initialTitle]
  );

  const handleSubmit = async () => {
    if (posting.current) return;
    if (!user) {
      Alert.alert('Error', 'You must be logged in');
      return;
    }
    posting.current = true;
    setSubmitting(true);
    const draft = {
      title,
      description,
      urgency,
      category,
      propertyId: params?.propertyId,
      propertyAddress: params?.propertyAddress,
      homeownerId: user.id,
      roomIds: roomIds.length > 0 ? roomIds : undefined,
    };
    const result = await submission
      .current(draft, async () => ({}))
      .then(({ submissionId }) => submitQuickJob({ ...draft, submissionId }))
      .catch(() => ({
        ok: false as const,
        code: 'API_ERROR' as const,
        message:
          'Couldn’t post your job. Your details are still here. Please try again.',
      }));
    if (!result.ok) {
      posting.current = false;
      setSubmitting(false);
      // Homeowner phone-verification 403 → open the verify modal and
      // retry this submission once verified (draft state is intact).
      if (phoneVerification.intercept(result.message, () => handleSubmit())) {
        return;
      }
      Alert.alert(
        result.code === 'VALIDATION' ? 'Cannot post yet' : 'Error',
        result.message
      );
      return;
    }

    // 2026-06-06 audit: refresh the job lists so the just-posted job shows
    // on return without a manual pull-to-refresh.
    queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
    queryClient.invalidateQueries({ queryKey: ['homeownerJobs', user.id] });
    queryClient.invalidateQueries({ queryKey: ['property-jobs'] });
    allowExit();
    Alert.alert(
      'Job posted',
      title,
      [{ text: 'View job', onPress: () => openCreatedJob(result.jobId) }],
      { cancelable: false }
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <QuickJobHeader onBack={() => navigation.goBack()} />

      <ScrollView
        automaticallyAdjustKeyboardInsets
        style={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps='handled'
      >
        <Text style={styles.subtitle}>
          {initialCategory
            ? 'Check the job details before posting.'
            : 'Choose a common repair or describe the work below.'}
        </Text>

        <PhoneVerificationBanner />

        <PropertyBanner
          propertyName={params?.propertyName}
          propertyAddress={params?.propertyAddress}
        />

        <RoomScopePicker
          propertyId={params?.propertyId}
          selectedIds={roomIds}
          onChange={setRoomIds}
        />

        <RepairTemplateGrid
          initialCategory={initialCategory}
          selectedTemplate={selectedTemplate}
          onSelect={handleTemplateSelect}
        />

        <IssueDescription
          title={title}
          setTitle={(value) => {
            setSelectedTemplate(null);
            setTitle(value);
          }}
          description={description}
          setDescription={(value) => {
            setSelectedTemplate(null);
            setDescription(value);
          }}
        />

        <UrgencyGrid urgency={urgency} onChange={setUrgency} />
        <Text style={{ color: me.ink2, fontSize: 13, lineHeight: 19 }}>
          The contractor will need to take photos before starting work.
        </Text>

        <TouchableOpacity
          accessibilityRole='button'
          style={styles.moreOptionsLink}
          onPress={() => {
            navigation.push('ServiceRequest', {
              propertyId: params?.propertyId,
              priority: urgencyToCanonical(urgency),
              draft: {
                category: category ? normalizeJobCategory(category) : '',
                title,
                description,
                roomIds,
                timing: urgency,
              },
            });
          }}
        >
          <Text style={styles.moreOptionsText}>
            Need more options? Use the full form
          </Text>
          <Ionicons name='arrow-forward' size={16} color={me.ink3} />
        </TouchableOpacity>
      </ScrollView>

      <SubmitFooter
        bottomInset={insets.bottom}
        submitting={submitting}
        onSubmit={handleSubmit}
      />
      <PhoneVerificationModal
        visible={phoneVerification.visible}
        onClose={phoneVerification.close}
        onVerified={phoneVerification.handleVerified}
      />
    </View>
  );
};

export default QuickJobPostScreen;
