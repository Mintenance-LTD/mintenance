import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Alert,
  TextInput,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons as Icon } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { logger } from '@mintenance/shared';
import { me } from '../../design-system/mint-editorial';
import { useAuth } from '../../contexts/AuthContext';
import { mobileApiClient } from '../../utils/mobileApiClient';
import { AssessmentStep } from './types';
import { AssessmentHeader } from './components/AssessmentHeader';
import { ProgressBar } from './components/ProgressBar';
import { StepCard } from './components/StepCard';
import { TipsCard } from './components/QuickActions';
import {
  PropertyInfo,
  INITIAL_STEPS,
} from './PropertyAssessmentScreen/constants';
import { styles } from './PropertyAssessmentScreen/styles';
import { PropertyInfoForm } from './PropertyAssessmentScreen/PropertyInfoForm';
import { PhotosGrid } from './PropertyAssessmentScreen/PhotosGrid';
import { ReviewSummary } from './PropertyAssessmentScreen/ReviewSummary';
import { uploadPhotosToStorage } from './PropertyAssessmentScreen/uploadPhotos';
import { currentLease } from '../../services/offline/outboxSession';
import { useAssessmentAvailability } from '../../services/assessmentPhotos';
import { triggerAIAnalysis } from './PropertyAssessmentScreen/triggerAIAnalysis';
import { useAssessmentLocation } from './PropertyAssessmentScreen/useAssessmentLocation';

interface Props {
  navigation: {
    navigate: (screen: string, params?: Record<string, unknown>) => void;
    goBack: () => void;
  };
  route: {
    params?: {
      propertyId?: string;
      propertyAddress?: string;
    };
  };
}

export const PropertyAssessmentScreen: React.FC<Props> = ({
  navigation,
  route,
}) => {
  const { propertyId, propertyAddress } = route.params || {};
  const { user } = useAuth();

  const scrollRef = useRef<ScrollView>(null);
  const stepPositions = useRef<Record<string, number>>({});
  const pendingScrollStep = useRef<string | null>(null);
  const submitting = useRef(false);
  const propertyEdited = useRef(false);
  const availability = useAssessmentAvailability();
  const aiEnabled = availability?.photoChecksEnabled;
  const walkthroughEnabled = availability?.walkthroughEnabled;
  const [savedId, setSavedId] = useState<string>();
  const [attachmentUnconfirmed, setAttachmentUnconfirmed] = useState(false);

  const [submitted, setSubmitted] = useState(false);
  const [activeStep, setActiveStep] = useState<string | null>(null);

  // Step management
  const [assessmentSteps, setAssessmentSteps] =
    useState<AssessmentStep[]>(INITIAL_STEPS);

  // Step 1 — Property info
  const [showPropertyForm, setShowPropertyForm] = useState(false);
  const [propertyInfo, setPropertyInfo] = useState<PropertyInfo>({
    propertyType: '',
    bedrooms: '',
    yearBuilt: '',
    description: '',
  });

  // Step 2 — Video
  const [videoUri, setVideoUri] = useState<string | null>(null);

  // Step 3 — Photos
  const [photos, setPhotos] = useState<string[]>([]);

  // Step 4 — Notes
  const [showNotes, setShowNotes] = useState(false);
  const [manualNotes, setManualNotes] = useState('');

  // Step 5 — Review
  const [showReview, setShowReview] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // GPS location (opt-in) — hook captures once on mount, graceful fallback
  const gpsLocation = useAssessmentLocation();

  // Room metadata (optional) — set via PropertyInfoForm
  const [roomMetadata, setRoomMetadata] = useState<{
    room?: string;
    floor?: number;
  }>({});

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  const updateStepStatus = useCallback(
    (stepId: string, status: AssessmentStep['status']) => {
      setAssessmentSteps((steps) =>
        steps.map((step) => (step.id === stepId ? { ...step, status } : step))
      );
    },
    []
  );

  // Pre-fill property info from the property record if we were given a propertyId
  useEffect(() => {
    if (!propertyId) return;
    let cancelled = false;
    (async () => {
      try {
        const { mobileApiClient } = await import('../../utils/mobileApiClient');
        // API returns property data at root level (not nested under .property)
        // 2026-06-06 audit: `properties` has no `description` column (only
        // access_notes), so the previous `description` prefill always read
        // undefined. Dropped the phantom field.
        const p = await mobileApiClient.get<{
          property_type?: string;
          bedrooms?: number | null;
          year_built?: number | null;
        }>(`/api/properties/${propertyId}`);
        if (cancelled || !p || propertyEdited.current) return;
        setPropertyInfo((prev) => ({
          propertyType: p.property_type
            ? p.property_type.charAt(0).toUpperCase() +
              p.property_type.slice(1).toLowerCase()
            : prev.propertyType,
          bedrooms: p.bedrooms != null ? String(p.bedrooms) : prev.bedrooms,
          yearBuilt:
            p.year_built != null ? String(p.year_built) : prev.yearBuilt,
          description: prev.description,
        }));
        if (p.property_type) updateStepStatus('property_info', 'completed');
      } catch {
        /* pre-fill is non-critical; user can fill manually */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [propertyId, updateStepStatus]);

  const requirePhotos =
    !videoUri && (walkthroughEnabled === false || photos.length > 0);
  const steps = assessmentSteps.map((step) => {
    if (step.id === 'video_walkthrough')
      return {
        ...step,
        required: !requirePhotos,
        description:
          walkthroughEnabled === false
            ? 'AI walkthroughs are not enabled. Add property photos below.'
            : step.description,
      };
    if (step.id === 'photos') return { ...step, required: requirePhotos };
    return step;
  });
  const requiredSteps = steps.filter((step) => step.required);
  const completedRequired = requiredSteps.filter(
    (step) => step.status === 'completed'
  ).length;
  const progressPercentage = Math.round(
    (completedRequired / requiredSteps.length) * 100
  );

  // ---------------------------------------------------------------------------
  // Step 1 — Property Info
  // ---------------------------------------------------------------------------
  const handlePropertyInfoSave = () => {
    if (!propertyInfo.propertyType) {
      Alert.alert('Required', 'Please select a property type.');
      return;
    }
    updateStepStatus('property_info', 'completed');
    setShowPropertyForm(false);
    setActiveStep(null);
    Keyboard.dismiss();
  };

  // ---------------------------------------------------------------------------
  // Step 2 — Video (navigate to existing VideoCaptureScreen)
  //
  // 2026-04-30 audit P0-3: do NOT mint a fake `assessment_${Date.now()}`
  // id any more. The real assessment row is created in
  // handleSubmitAssessment via POST /api/assessments. Video upload is now
  // anchored on `propertyId` (server attaches it to the real assessment
  // row when the user submits) — the queue carries propertyId through
  // into VideoService.uploadVideo so the server creates one row, not two.
  // ---------------------------------------------------------------------------
  // Video step launches the VLM walkthrough: record → assess on-device keyframes
  // → show the survey immediately. Replaces the retired SAM2 upload pipeline.
  const handleStartVideoCapture = () => {
    if (walkthroughEnabled === false) {
      Alert.alert(
        'AI walkthroughs are not enabled',
        'Add photos instead. You can save the assessment without AI.'
      );
      return;
    }
    if (!propertyId) {
      Alert.alert(
        'Add property first',
        'Save the property details before running an AI walkthrough.'
      );
      return;
    }
    // Choose a room first. The recorder's whole-property script is a fixed
    // exterior→interior→damage→recap sequence on a timer, so reaching it
    // directly meant someone filming a kitchen was told to "pan across the
    // front facade". RoomPicker still offers the whole-property pass.
    navigation.navigate('RoomPicker', {
      propertyId,
      onComplete: (assessmentId: string) => {
        setVideoUri(assessmentId);
        updateStepStatus('video_walkthrough', 'completed');
      },
    });
  };

  // ---------------------------------------------------------------------------
  // Step 3 — Photos (pick from camera or gallery directly)
  // ---------------------------------------------------------------------------
  const choosePhoto = async (source: 'camera' | 'gallery') => {
    if (photos.length >= 10) {
      Alert.alert(
        'Photo limit reached',
        'Remove a photo before adding another.'
      );
      return;
    }
    try {
      const camera = source === 'camera';
      const permission = camera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (permission.status !== 'granted') {
        Alert.alert(
          'Permission required',
          camera
            ? 'Camera access is needed to take photos.'
            : 'Gallery access is needed to pick photos.'
        );
        return;
      }
      const result = camera
        ? await ImagePicker.launchCameraAsync({
            quality: 0.8,
            allowsEditing: false,
          })
        : await ImagePicker.launchImageLibraryAsync({
            quality: 0.8,
            allowsMultipleSelection: true,
            selectionLimit: 10 - photos.length,
          });
      if (result.canceled) return;
      const selected = result.assets?.map((asset) => asset.uri).filter(Boolean);
      if (!selected?.length) throw new Error('Empty selection');
      setPhotos((prev) => [...prev, ...selected].slice(0, 10));
      updateStepStatus('photos', 'completed');
    } catch {
      Alert.alert(
        'Photo unavailable',
        'Try again or choose a different photo source.'
      );
    }
  };

  const handleTakePhoto = () => void choosePhoto('camera');
  const handlePickFromGallery = () => void choosePhoto('gallery');
  const handleRemovePhoto = (index: number) => {
    const next = photos.filter((_, i) => i !== index);
    setPhotos(next);
    if (!next.length) updateStepStatus('photos', 'pending');
  };

  // ---------------------------------------------------------------------------
  // Step press router
  // ---------------------------------------------------------------------------
  const handleStepPress = (step: AssessmentStep) => {
    if (isSubmitting || submitted || savedId) return;
    Keyboard.dismiss();
    setActiveStep(step.id);
    pendingScrollStep.current = step.id;
    setShowPropertyForm(false);
    setShowNotes(false);
    setShowReview(false);
    scrollRef.current?.scrollTo({
      y: stepPositions.current[step.id] ?? 0,
      animated: true,
    });
    switch (step.id) {
      case 'property_info':
        setShowPropertyForm(true);
        if (step.status === 'pending')
          updateStepStatus('property_info', 'in_progress');
        break;
      case 'video_walkthrough':
        handleStartVideoCapture();
        break;
      case 'photos':
        Alert.alert('Add Photos', 'Choose a source', [
          { text: 'Camera', onPress: handleTakePhoto },
          { text: 'Gallery', onPress: handlePickFromGallery },
          { text: 'Cancel', style: 'cancel' },
        ]);
        break;
      case 'manual_notes':
        setShowNotes(true);
        if (step.status === 'pending')
          updateStepStatus('manual_notes', 'in_progress');
        break;
      case 'review':
        handleReviewAssessment();
        break;
    }
  };

  // ---------------------------------------------------------------------------
  // Step 5 — Review & Submit
  // ---------------------------------------------------------------------------
  const handleReviewAssessment = () => {
    const incompleteRequired = steps.filter(
      (step) =>
        step.required && step.id !== 'review' && step.status !== 'completed'
    );
    if (incompleteRequired.length > 0) {
      Alert.alert(
        'Incomplete Assessment',
        `Please complete: ${incompleteRequired.map((s) => (s.id === 'video_walkthrough' ? 'video walkthrough or property photos' : s.title)).join(', ')}`
      );
      return;
    }
    updateStepStatus('review', 'in_progress');
    setShowReview(true);
  };

  const handleSubmitAssessment = async (requestAnalysis: boolean) => {
    if (submitting.current || submitted || attachmentUnconfirmed) return;
    if (!propertyInfo.propertyType || (!videoUri && !photos.length)) {
      Alert.alert(
        'Incomplete Assessment',
        'Complete property information and add photos or a walkthrough before submitting.'
      );
      return;
    }
    const lease = currentLease();
    submitting.current = true;
    setIsSubmitting(true);

    try {
      if (!user?.id) {
        Alert.alert('Error', 'You must be logged in to submit an assessment.');
        return;
      }

      // Build assessment_data JSON payload with all gathered data
      const assessmentData = {
        property_info: propertyInfo,
        property_address: propertyAddress || null,
        steps_completed: assessmentSteps
          .filter((s) => s.status === 'completed')
          .map((s) => s.id),
        manual_notes: manualNotes || null,
        has_video: !!videoUri,
        photo_count: photos.length,
        submitted_from: 'mobile_app',
        submitted_at: new Date().toISOString(),
        gps: gpsLocation || null,
        room_metadata: roomMetadata,
      };

      // Two-step server-side create: 1) POST /api/assessments to mint
      // the row (NOT NULL defaults applied server-side), 2) upload
      // photos to storage using the new id, 3) POST .../images to
      // attach them. Direct DB inserts moved off the client so RLS /
      // ownership lives in one place.
      let assessmentId = savedId;
      if (!assessmentId) {
        try {
          const createResp = await mobileApiClient.post<{
            assessment: { id: string; image_count: number };
          }>('/api/assessments', {
            property_id: propertyId || undefined,
            assessment_data: assessmentData,
            gps: gpsLocation || undefined,
            room_metadata:
              roomMetadata && (roomMetadata.room || roomMetadata.floor != null)
                ? roomMetadata
                : undefined,
          });
          if (!createResp?.assessment?.id)
            throw new Error(
              'Assessment save could not be confirmed. Check assessment history before retrying.'
            );
          assessmentId = createResp.assessment.id;
          if (lease !== currentLease()) return;
          setSavedId(assessmentId);
        } catch (err) {
          logger.error('Failed to save assessment', { error: err });
          Alert.alert(
            'Error',
            err instanceof Error
              ? err.message
              : 'Failed to save assessment. Please try again.'
          );
          return;
        }
      }
      if (photos.length) {
        let uploadedUrls: string[];
        try {
          uploadedUrls = await uploadPhotosToStorage(photos, assessmentId);
          if (uploadedUrls.length !== photos.length)
            throw new Error('Incomplete upload');
        } catch {
          Alert.alert(
            'Assessment saved without photos',
            'Check your connection and retry the upload here. Your photos are still selected and no analysis has run.'
          );
          return;
        }

        // If a server reply is lost after insert, blindly retrying would
        // append duplicates. Check the existing assessment before proceeding.
        try {
          const attachment = await mobileApiClient.post<{ attached: number }>(
            `/api/assessments/${assessmentId}/images`,
            { urls: uploadedUrls }
          );
          if (attachment?.attached !== photos.length)
            throw new Error('Unconfirmed attachment');
        } catch {
          setAttachmentUnconfirmed(true);
          Alert.alert(
            'Check assessment history',
            'Your assessment was saved but the photo attachment could not be confirmed. No analysis has been requested.',
            [{ text: 'OK', onPress: () => navigation.goBack() }]
          );
          return;
        }
      }

      if (lease !== currentLease()) return;
      const analyse =
        aiEnabled === true && requestAnalysis && photos.length > 0;
      if (analyse) void triggerAIAnalysis(assessmentId);
      setSubmitted(true);
      updateStepStatus('review', 'completed');
      Alert.alert(
        'Assessment Submitted',
        analyse
          ? 'Assessment saved. Check assessment history for analysis progress or to retry.'
          : photos.length
            ? 'Your assessment and photos are saved. No photo analysis was requested.'
            : 'Your property assessment has been saved.',
        [{ text: 'OK', onPress: () => navigation.goBack() }]
      );
    } catch (error) {
      logger.error('Assessment submission failed', { error });
      Alert.alert('Error', 'Something went wrong. Please try again.');
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <SafeAreaView style={styles.container}>
      <AssessmentHeader
        propertyAddress={propertyAddress}
        onGoBack={() => navigation.goBack()}
      />
      <ProgressBar
        percentage={progressPercentage}
        completedSteps={completedRequired}
        totalSteps={requiredSteps.length}
        requiredOnly
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          ref={scrollRef}
          onContentSizeChange={() => {
            const target = pendingScrollStep.current;
            if (target) {
              scrollRef.current?.scrollTo({
                y: stepPositions.current[target] ?? 0,
                animated: true,
              });
              pendingScrollStep.current = null;
            }
          }}
          keyboardShouldPersistTaps='handled'
          keyboardDismissMode='on-drag'
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          {/* Assessment Steps */}
          <View
            style={styles.stepsSection}
            pointerEvents={isSubmitting || submitted ? 'none' : 'auto'}
          >
            <Text style={styles.sectionTitle}>Assessment Steps</Text>
            {steps.map((step, index) => (
              <View
                key={step.id}
                onLayout={(event) => {
                  stepPositions.current[step.id] = event.nativeEvent.layout.y;
                }}
              >
                <StepCard
                  step={step}
                  stepNumber={index + 1}
                  onPress={() => handleStepPress(step)}
                />
                {/* Step 1: Property Info Form */}
                {step.id === 'property_info' && showPropertyForm && (
                  <PropertyInfoForm
                    propertyInfo={propertyInfo}
                    setPropertyInfo={(value) => {
                      propertyEdited.current = true;
                      setPropertyInfo(value);
                    }}
                    roomMetadata={roomMetadata}
                    setRoomMetadata={setRoomMetadata}
                    onSave={handlePropertyInfoSave}
                  />
                )}

                {/* Step 2: Video indicator */}
                {step.id === 'video_walkthrough' && videoUri && (
                  <View style={styles.formSection}>
                    <Text style={styles.sectionTitle}>Video Captured</Text>
                    <View style={styles.videoDoneRow}>
                      <Icon name='check-circle' size={20} color={me.brand} />
                      <Text style={styles.videoDoneText}>
                        Video walkthrough recorded
                      </Text>
                    </View>
                  </View>
                )}

                {/* Step 3: Photos grid */}
                {step.id === 'photos' &&
                  activeStep === 'photos' &&
                  photos.length > 0 && (
                    <PhotosGrid
                      photos={photos}
                      onTakePhoto={handleTakePhoto}
                      onPickFromGallery={handlePickFromGallery}
                      onRemovePhoto={handleRemovePhoto}
                    />
                  )}

                {/* Step 4: Manual Notes */}
                {step.id === 'manual_notes' && showNotes && (
                  <View style={styles.formSection}>
                    <Text style={styles.sectionTitle}>Manual Notes</Text>
                    <TextInput
                      style={styles.notesInput}
                      multiline
                      numberOfLines={5}
                      placeholder='Add your observations, context, or notes about the property...'
                      placeholderTextColor={me.ink3}
                      value={manualNotes}
                      onChangeText={(text) => {
                        setManualNotes(text);
                        updateStepStatus(
                          'manual_notes',
                          text.trim().length > 0 ? 'completed' : 'in_progress'
                        );
                      }}
                      textAlignVertical='top'
                    />
                  </View>
                )}

                {/* Step 5: Review & Submit */}
                {step.id === 'review' && showReview && (
                  <ReviewSummary
                    propertyAddress={propertyAddress}
                    propertyInfo={propertyInfo}
                    videoUri={videoUri}
                    photosCount={photos.length}
                    manualNotes={manualNotes}
                    progressPercentage={progressPercentage}
                    isSubmitting={
                      isSubmitting || submitted || attachmentUnconfirmed
                    }
                    aiEnabled={aiEnabled === true}
                    retryUpload={!!savedId && !submitted}
                    onSubmit={handleSubmitAssessment}
                  />
                )}
              </View>
            ))}
          </View>

          {/* Quick actions */}
          {walkthroughEnabled !== false && !savedId && (
            <View style={styles.quickActions}>
              <TouchableOpacity
                style={styles.primaryAction}
                onPress={handleStartVideoCapture}
                disabled={isSubmitting || submitted}
                activeOpacity={0.8}
              >
                <Icon name='auto-awesome' size={22} color={me.onBrand} />
                <Text style={styles.primaryActionText}>
                  AI Video Walkthrough
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <TipsCard />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};
