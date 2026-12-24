import { jobSubmission } from '../utils/jobSubmission';
import { currentLease } from '../services/offline/outboxSession';
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { JobsStackParamList } from '../navigation/types';
import { useAuth } from '../contexts/AuthContext';
import { readPhotoDraft, forgetPhotoDraft } from './ai/photoJobDraft';
import { useCreateJob } from '../hooks/useJobs';
import { validateJobDraft } from '@mintenance/api-contracts';
import { logger } from '../utils/logger';
import { SecurityManager } from '../utils/SecurityManager';
import { PerformanceOptimizer } from '../utils/PerformanceOptimizer';
import { uploadJobPhotos } from '../utils/uploadJobPhotos';
import {
  ErrorManager,
  ErrorCategory,
  ErrorSeverity,
} from '../utils/ErrorManager';
import { JobPostingFormFields } from './job-form/JobPostingFormFields';
import { TenancyFields, type TenancyState } from './job-form/TenancyFields';
import { JOB_CATEGORIES } from './job-form/constants';
import { me } from '../design-system/mint-editorial';
import { goToTab } from '../navigation/hooks';
import { useSilverMode } from '../hooks/useSilverMode';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { usePhoneVerificationGate } from '../hooks/usePhoneVerificationGate';
import { PhoneVerificationModal } from '../components/verification/PhoneVerificationModal';
import { PhoneVerificationBanner } from '../components/verification/PhoneVerificationBanner';

interface Props {
  route?: { params?: JobsStackParamList['JobPosting'] };
  navigation: NativeStackNavigationProp<JobsStackParamList, 'JobPosting'>;
}

const JobPostingScreen: React.FC<Props> = ({ navigation, route }) => {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [title, setTitle] = useState('');
  const [draft] = useState(() =>
    readPhotoDraft(route?.params?.photoDraftKey, user?.id)
  );
  useEffect(() => {
    forgetPhotoDraft(draft?.key);
  }, [draft]);
  const [description, setDescription] = useState(draft?.description ?? '');
  const [location, setLocation] = useState('');
  const [initialCategory] = useState(
    () =>
      JOB_CATEGORIES.find(
        (option) => option.value === route?.params?.presetCategory
      )?.value ?? 'handyman'
  );
  const [category, setCategory] = useState(initialCategory);
  const [urgency, setUrgency] = useState<'low' | 'medium' | 'high'>('medium');
  const [validationErrors, setValidationErrors] = useState<
    Record<string, string>
  >({});
  const [photos, setPhotos] = useState<string[]>(draft ? [draft.uri] : []);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [submissionSuccess, setSubmissionSuccess] = useState(false);
  // R6 #19 landlord / tenancy fields
  const [tenancy, setTenancy] = useState<TenancyState>({
    isRentalProperty: false,
    whoPays: 'me',
    payerEmail: '',
  });

  const submission = React.useRef(jobSubmission<{ photos: string[] }>());
  const posting = React.useRef(false);
  const createJobMutation = useCreateJob();
  const phoneVerification = usePhoneVerificationGate();
  // 2026-05-23: silver-mode users used to be auto-routed to a
  // separate 3-step PostJobWizardScreen. That screen duplicated this
  // one's validation + submit pipeline and was already starting to
  // drift (audit P2). Retired in favour of plumbing `silverMode`
  // through to JobPostingFormFields so the full screen scales fonts
  // + raises touch targets for the silver-mode audience.
  const { silverMode } = useSilverMode();

  // Discard-prompt — fields all start empty, so any user-typed
  // content (incl. selecting a non-default category, urgency, or
  // adding a photo) marks the form dirty.
  const isDirty = !!(
    category !== initialCategory ||
    urgency !== 'medium' ||
    title ||
    description ||
    location ||
    photos.length > 0 ||
    tenancy.isRentalProperty ||
    tenancy.payerEmail
  );
  const allowExit = useUnsavedChanges(isDirty);

  useEffect(() => {
    if (user && user.role !== 'homeowner') {
      goToTab(navigation, 'HomeTab');
    }
  }, [user, navigation]);

  const handleAddPhoto = async () => {
    if (photos.length >= 3) {
      ErrorManager.handleValidationError(['Maximum 3 photos allowed']);
      return;
    }
    try {
      PerformanceOptimizer.startMetric('photo-selection');
      const ImagePicker = await import('expo-image-picker');
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 1,
      });
      if (!result.canceled && result.assets?.[0]) {
        const newPhotoUri = result.assets[0].uri;
        if (
          newPhotoUri.startsWith('file://') ||
          newPhotoUri.startsWith('content://')
        ) {
          const validation =
            await SecurityManager.validateFileUpload(newPhotoUri);
          if (!validation.isValid) {
            ErrorManager.handleValidationError(validation.errors);
            return;
          }
        }
        setPhotos((prev) => [...prev, newPhotoUri]);
      }
      PerformanceOptimizer.endMetric('photo-selection');
    } catch (error) {
      ErrorManager.handleError(error as Error, {
        category: ErrorCategory.SYSTEM,
        severity: ErrorSeverity.MEDIUM,
      });
    }
  };

  const handleRemovePhoto = (index: number) => {
    setPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  /**
   * 2026-05-22: budget input removed from this screen. The shared
   * `validateJobDraft` adapter from `@mintenance/api-contracts` runs the
   * SAME server schema, so client-side errors here mirror the wire-level
   * Zod errors exactly.
   */
  const validateField = (fieldName: string, value: string): string => {
    const draft: Parameters<typeof validateJobDraft>[0] = {
      [fieldName]: value,
      // Mark the OTHER required fields as syntactically valid so the
      // adapter only complains about THIS field. Trim to non-empty
      // safe defaults for the schema's minimum lengths.
      ...(fieldName !== 'title' && { title: title || 'Placeholder Title' }),
      ...(fieldName !== 'description' && {
        description: description || 'Placeholder description text 20+',
      }),
      ...(fieldName !== 'location' && { location: location || 'placeholder' }),
    };
    const result = validateJobDraft(draft);
    if (!result.ok) {
      const fieldError = result.errors.find((e) => e.field === fieldName);
      if (fieldError) return fieldError.message;
    }
    return '';
  };

  const handleFieldChange = (fieldName: string, value: string) => {
    switch (fieldName) {
      case 'title':
        setTitle(value);
        break;
      case 'description':
        setDescription(value);
        break;
      case 'location':
        setLocation(value);
        break;
    }
    const error = validateField(fieldName, value);
    setValidationErrors((prev) => ({ ...prev, [fieldName]: error }));
  };

  const handleSubmit = async () => {
    PerformanceOptimizer.startMetric('job-submission');
    setSubmissionError(null);
    setSubmissionSuccess(false);

    const titleValidation = SecurityManager.validateTextInput(title, {
      maxLength: 100,
      minLength: 3,
      fieldName: 'Title',
    });
    const descriptionValidation = SecurityManager.validateTextInput(
      description,
      { maxLength: 1000, minLength: 10, fieldName: 'Description' }
    );
    const locationValidation = SecurityManager.validateTextInput(location, {
      maxLength: 200,
      minLength: 2,
      fieldName: 'Location',
    });
    const allErrors = [
      ...titleValidation.errors,
      ...descriptionValidation.errors,
      ...locationValidation.errors,
    ];

    const errors = {
      title: validateField('title', title),
      description: validateField('description', description),
      location: validateField('location', location),
    };
    setValidationErrors(errors);

    // 2026-05-22: photos required on every job (replaces the old
    // budget>£500 gate). Surface inline before falling through.
    if (photos.length < 1) {
      Alert.alert(
        'Photos required',
        'Please add at least one photo so contractors can quote accurately.'
      );
      return;
    }

    if (Object.values(errors).some((e) => e !== '') || allErrors.length > 0) {
      if (allErrors.length > 0) {
        ErrorManager.handleValidationError(allErrors);
      } else {
        Alert.alert(
          'Validation Error',
          'Please fix the errors in the form before submitting'
        );
      }
      return;
    }

    if (!user) {
      Alert.alert('Error', 'You must be logged in to post a job');
      return;
    }

    if (posting.current) return;
    posting.current = true;
    const lease = currentLease();
    setIsSubmitting(true);
    try {
      logger.info('Submitting job posting', {
        title,
        category,
        urgency,
      });
      // R6 #19 tenancy metadata — only attached when the user opted in.
      const tenancyMetadata =
        tenancy.whoPays === 'someone_else' && tenancy.payerEmail.trim()
          ? {
              who_pays: 'someone_else',
              payer_email: tenancy.payerEmail.trim().toLowerCase(),
            }
          : undefined;

      // Audit follow-up (2026-04-29): the create-job route's URL
      // validator rejects local device paths (`file://...`,
      // `content://...`), so we have to first upload each photo to
      // `/api/jobs/upload-photos` and feed the resulting public URLs
      // into the create payload. Same pattern `useServiceRequestForm`
      // uses; both call the shared `uploadJobPhotos` helper now.
      const { photos: uploadedPhotoUrls, submissionId } =
        await submission.current(
          [
            user.id,
            title,
            description,
            location,
            category,
            urgency,
            tenancy,
            photos,
          ],
          async () => ({ photos: await uploadJobPhotos(photos) })
        );
      const result = await createJobMutation.mutateAsync({
        submissionId,
        title: title.trim(),
        description: description.trim(),
        location: location.trim(),
        homeownerId: user.id,
        category,
        urgency,
        photos: uploadedPhotoUrls.length > 0 ? uploadedPhotoUrls : undefined,
        is_rental_property: tenancy.isRentalProperty || undefined,
        tenancy_metadata: tenancyMetadata,
      });
      if (!result?.id || result.id.startsWith('temp_'))
        throw new Error('Job not confirmed. Check your jobs before retrying.');
      if (lease !== currentLease()) return;
      setSubmissionSuccess(true);
      const delay = process.env.NODE_ENV === 'test' ? 0 : 1500;
      setTimeout(() => {
        // Bypass the discard prompt — the post just succeeded so
        // there's nothing to lose by navigating to the job page.
        if (lease !== currentLease()) return;
        allowExit();
        navigation.navigate('JobDetails', { jobId: result.id });
      }, delay);
    } catch (error) {
      // Homeowner phone-verification 403 → open the verify modal and
      // retry this submission once verified (draft state is intact).
      if (phoneVerification.intercept(error, () => handleSubmit())) {
        return; // finally still resets the submitting state
      }
      logger.error('Job posting failed:', error);
      setSubmissionError((error as Error).message || 'Failed to create job');
      ErrorManager.handleError(error as Error, {
        category: ErrorCategory.SYSTEM,
        severity: ErrorSeverity.HIGH,
      });
    } finally {
      posting.current = false;
      setIsSubmitting(false);
      PerformanceOptimizer.endMetric('job-submission');
    }
  };

  return (
    <View style={styles.container}>
      {/* 2026-05-22 Mint Editorial v2: top bar (back arrow only) +
          separate paper-feel screenHeader block. Replaces the
          centred phone-app navbar (back ← "Post a Job" → spacer)
          to match HomeownerDashboard / BusinessHub / Finance and
          the rest of the editorial surfaces. */}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          accessibilityRole='button'
          accessibilityLabel='Go back'
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name='arrow-back' size={20} color={me.ink} />
        </TouchableOpacity>
      </View>
      <View style={styles.screenHeader}>
        <Text style={styles.eyebrow}>New job</Text>
        <Text style={styles.headline} accessibilityRole='header'>
          Post a Job
        </Text>
        <Text style={styles.sub}>
          Describe the work and add photos — contractors will quote and you
          choose the bid that suits you best.
        </Text>
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <PhoneVerificationBanner
          style={{ marginHorizontal: 20, marginTop: 4 }}
        />
        <JobPostingFormFields
          title={title}
          description={description}
          location={location}
          category={category}
          urgency={urgency}
          photos={photos}
          checkedPhoto={
            draft &&
            draft.userId === user?.id &&
            photos.length === 1 &&
            photos[0] === draft.uri
              ? (draft.result ?? undefined)
              : undefined
          }
          validationErrors={validationErrors}
          jobCategories={JOB_CATEGORIES}
          silverMode={silverMode}
          onFieldChange={handleFieldChange}
          onCategoryChange={setCategory}
          onUrgencyChange={setUrgency}
          onAddPhoto={handleAddPhoto}
          onRemovePhoto={handleRemovePhoto}
        />

        {/* R6 #19 landlord / tenancy optional fields */}
        <TenancyFields value={tenancy} onChange={setTenancy} />
      </ScrollView>

      <View style={styles.footer}>
        {submissionSuccess && (
          <View testID='success-message' style={styles.messageContainer}>
            <View style={styles.successIconWrap}>
              <Ionicons name='checkmark-circle' size={16} color={me.brand} />
            </View>
            <Text style={styles.successText}>Job posted successfully!</Text>
          </View>
        )}
        {submissionError && (
          <View testID='error-message' style={styles.messageContainer}>
            <View style={styles.errorIconWrap}>
              <Ionicons name='alert-circle' size={16} color={me.errFg} />
            </View>
            <Text style={styles.errorText}>{submissionError}</Text>
          </View>
        )}
        {isSubmitting && (
          <View testID='loading-spinner' style={styles.loadingContainer}>
            <ActivityIndicator size='small' color={me.brand} />
            <Text style={styles.loadingText}>Posting job...</Text>
          </View>
        )}
        <TouchableOpacity
          style={[styles.submitButton, isSubmitting && { opacity: 0.5 }]}
          onPress={handleSubmit}
          disabled={isSubmitting}
          accessibilityRole='button'
          accessibilityLabel={isSubmitting ? 'Posting job' : 'Post job'}
          accessibilityState={{ disabled: isSubmitting }}
        >
          <Ionicons
            name='add-circle-outline'
            size={20}
            color={me.onBrand}
            style={{ marginRight: 8 }}
          />
          <Text style={styles.submitButtonText}>
            {isSubmitting ? 'Posting...' : 'Post Job'}
          </Text>
        </TouchableOpacity>
      </View>
      <PhoneVerificationModal
        visible={phoneVerification.visible}
        onClose={phoneVerification.close}
        onVerified={phoneVerification.handleVerified}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: me.bg,
  },
  // Editorial v2 top bar + screenHeader pair. Legacy `header` /
  // `headerTitle` styles (centred phone-app navbar) removed
  // alongside the JSX refactor.
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: me.bg2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  screenHeader: {
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 14,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: me.brand,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginBottom: 6,
  },
  headline: {
    fontFamily: me.font.display,
    fontSize: 28,
    lineHeight: 32,
    color: me.ink,
    letterSpacing: me.displayTracking,
  },
  sub: {
    fontSize: 13,
    color: me.ink3,
    marginTop: 6,
    lineHeight: 18,
  },
  content: {
    flex: 1,
  },
  footer: {
    padding: 16,
    paddingBottom: 24,
    backgroundColor: me.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: me.line,
  },
  messageContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
    gap: 8,
  },
  successIconWrap: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: me.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successText: {
    color: me.brand,
    fontSize: 14,
    fontWeight: '600',
  },
  errorIconWrap: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: me.errBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorText: {
    fontSize: 14,
    color: me.errFg,
    fontWeight: '500',
    flex: 1,
  },
  loadingContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
    marginBottom: 12,
    gap: 8,
  },
  loadingText: {
    color: me.ink2,
    fontSize: 14,
  },
  submitButton: {
    height: 52,
    backgroundColor: me.brand,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
  },
  submitButtonText: {
    color: me.onBrand,
    fontSize: 16,
    fontWeight: '700',
  },
});

export default JobPostingScreen;
