/**
 * Video Capture Screen with Guidance
 * Provides step-by-step guidance for property video capture
 * Uses expo-camera for cross-platform camera access
 */

/**
 * Video Capture Screen with Guidance
 * Provides step-by-step guidance for property video capture
 * Uses expo-camera for cross-platform camera access
 */
import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  View,
  ScrollView,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Dimensions,
  Modal,
  Linking,
} from 'react-native';
import { styles } from './videoCaptureStyles';
import { PhotoAnalysisNotice } from '../../components/ai/PhotoAnalysisNotice';
import {
  CameraView,
  useCameraPermissions,
  useMicrophonePermissions,
} from 'expo-camera';
import { useIsFocused } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import VideoService from '../../services/VideoService';
import { roomGuidancePhase } from '../../services/video/upload/roomGuidance';
import { runWalkthrough } from '../../services/walkthrough/KeyframeWalkthroughService';
import { logger } from '@mintenance/shared';
import Reanimated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  withRepeat,
  withSequence,
} from 'react-native-reanimated';
import { me } from '../../design-system/mint-editorial';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

interface CapturedVideo {
  uri: string;
}

interface Props {
  navigation: unknown;
  route: {
    params?: {
      assessmentId?: string;
      propertyId?: string;
      onComplete?: (videoId: string) => void;
      /**
       * Standalone VLM walkthrough mode (Phase C): instead of queuing the
       * video for server-side SAM2, extract keyframes on-device, assess them
       * via /api/assessments/walkthrough, and show the survey immediately.
       */
      walkthrough?: boolean;
      /**
       * Room-scoped walkthrough. When present the recorder runs a single
       * room-specific phase instead of the fixed whole-property script, and
       * the room travels with the assessment as context.
       */
      roomId?: string;
      roomName?: string;
      roomType?: string;
    };
  };
}

export const VideoCaptureScreen: React.FC<Props> = ({ navigation, route }) => {
  const { propertyId, onComplete, roomId, roomName, roomType } =
    route.params || {};
  const { t } = useTranslation();

  // Camera setup
  const cameraRef = useRef<CameraView>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();
  const isFocused = useIsFocused();

  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [currentPhaseIndex, setCurrentPhaseIndex] = useState(0);
  const [phaseProgress, setPhaseProgress] = useState(0);
  const [capturedVideo, setCapturedVideo] = useState<CapturedVideo | null>(
    null
  );

  // UI state
  const [showGuidance, setShowGuidance] = useState(true);
  const [showPreview, setShowPreview] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  // Animation values
  const recordingPulse = useSharedValue(1);
  const phaseProgressAnim = useSharedValue(0);
  const guidanceOpacity = useSharedValue(1);

  // Timer reference
  const timerRef = useRef<NodeJS.Timeout>(undefined);
  const phaseTimerRef = useRef<NodeJS.Timeout>(undefined);

  // A room-scoped walkthrough is one short, specific phase. The whole-property
  // script is a fixed 60s sequence that assumes you start outside and walk a
  // set route, so filming a kitchen with it told you to "pan across the front
  // facade" — it has no way to know where you are standing.
  const phases = useMemo(
    () =>
      roomId
        ? [roomGuidancePhase(roomType, roomName)]
        : VideoService.guidancePhases,
    [roomId, roomType, roomName]
  );

  // Get current guidance phase
  const currentPhase = phases[currentPhaseIndex] ?? phases[0];

  const hasPermission = cameraPermission?.granted && micPermission?.granted;

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (phaseTimerRef.current) clearInterval(phaseTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (isRecording && isFocused) {
      recordingPulse.value = withRepeat(
        withSequence(
          withTiming(1.2, { duration: 500 }),
          withTiming(1, { duration: 500 })
        ),
        -1
      );
    } else {
      recordingPulse.value = withTiming(1, { duration: 200 });
    }
    return () => cancelAnimation(recordingPulse);
  }, [isFocused, isRecording, recordingPulse]);

  const needsSettings = [cameraPermission, micPermission].some(
    (p) => p && !p.granted && !p.canAskAgain
  );
  const requestPermissions = async () => {
    try {
      if (needsSettings) return await Linking.openSettings();
      if (!cameraPermission?.granted) await requestCameraPermission();
      if (!micPermission?.granted) await requestMicPermission();
    } catch {
      Alert.alert(
        'Camera and microphone',
        'Check access in your phone settings and try again.'
      );
    }
  };

  const startRecording = async () => {
    if (!cameraRef.current || isRecording) return;

    try {
      setIsRecording(true);
      setRecordingDuration(0);
      setCurrentPhaseIndex(0);
      setPhaseProgress(0);

      // Start recording timer
      timerRef.current = setInterval(() => {
        setRecordingDuration((prev) => {
          const newDuration = prev + 1;
          if (newDuration >= VideoService.MAX_DURATION) {
            stopRecording();
          }
          return newDuration;
        });
      }, 1000);

      // Start phase timer
      updatePhaseProgress();

      // Start camera recording
      const video = await cameraRef.current.recordAsync({
        maxDuration: VideoService.MAX_DURATION,
      });

      if (video) {
        setCapturedVideo({ uri: video.uri });
        setShowPreview(true);
      }
      setIsRecording(false);
      if (timerRef.current) clearInterval(timerRef.current);
      if (phaseTimerRef.current) clearInterval(phaseTimerRef.current);
    } catch (error) {
      logger.error('Failed to start recording', { error });
      Alert.alert('Error', 'Failed to start recording');
      setIsRecording(false);
    }
  };

  const stopRecording = async () => {
    if (!cameraRef.current || !isRecording) return;

    try {
      cameraRef.current.stopRecording();

      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
      if (phaseTimerRef.current) {
        clearInterval(phaseTimerRef.current);
      }

      // Check minimum duration
      if (recordingDuration < VideoService.MIN_DURATION) {
        Alert.alert(
          'Video Too Short',
          `Please record at least ${VideoService.MIN_DURATION} seconds for proper analysis.`,
          [{ text: 'OK', onPress: () => setCapturedVideo(null) }]
        );
      }
    } catch (error) {
      logger.error('Failed to stop recording', { error });
    }
  };

  const updatePhaseProgress = () => {
    phaseTimerRef.current = setInterval(() => {
      setPhaseProgress((prev) => {
        const newProgress = prev + 1;
        const phaseDuration = phases[currentPhaseIndex]?.duration ?? 10;

        if (newProgress >= phaseDuration) {
          const nextIndex = currentPhaseIndex + 1;
          if (nextIndex < phases.length) {
            setCurrentPhaseIndex(nextIndex);
            guidanceOpacity.value = withSequence(
              withTiming(0, { duration: 200 }),
              withTiming(1, { duration: 200 })
            );
            return 0;
          }
        }

        phaseProgressAnim.value = withTiming(newProgress / phaseDuration, {
          duration: 1000,
        });

        return newProgress;
      });
    }, 1000);
  };

  // Standalone VLM walkthrough: extract keyframes on-device, assess via the
  // walkthrough route, then show the survey. Synchronous (no SAM2 polling).
  const processWalkthrough = async () => {
    if (!capturedVideo || isProcessing) return;
    if (!propertyId) {
      Alert.alert(
        'Missing property',
        'A property is required to run an AI walkthrough.'
      );
      return;
    }

    setIsProcessing(true);
    try {
      const result = await runWalkthrough({
        videoUri: capturedVideo.uri,
        durationMs: recordingDuration * 1000,
        propertyId,
        // Tell the surveyor model what it is looking at. Without this a
        // kitchen clip is assessed as an anonymous interior.
        ...(roomId
          ? {
              context: { room: { id: roomId, name: roomName, type: roomType } },
            }
          : {}),
      });
      // The route spreads the merged survey at the top level next to the meta
      // fields — there is no `result.assessment`. Reading one gave the result
      // screen `undefined`, which is why it rendered 0% confidence and no
      // findings. Split the meta off and pass the rest as the survey.
      const {
        assessmentId,
        frameCount,
        framesAssessed,
        frameUrls,
        ...assessment
      } = result;
      onComplete?.(assessmentId);
      (
        navigation as {
          navigate: (screen: string, params?: Record<string, unknown>) => void;
        }
      ).navigate('WalkthroughResult', {
        assessment,
        frameCount,
        framesAssessed,
        // Findings index into this, so a claim can be shown next to the frame
        // it was made from.
        frameUrls,
      });
    } catch (error) {
      logger.error('Walkthrough processing failed', { error });
      Alert.alert(
        'Walkthrough failed',
        error instanceof Error
          ? error.message
          : 'Could not analyse the walkthrough. Please try again.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  // Recording is processed exclusively through the VLM walkthrough now — the
  // SAM2 upload/queue/status path was retired. (The screen is only ever entered
  // with walkthrough mode; the flag is kept for clarity.)
  const processVideo = async () => {
    if (!capturedVideo) return;
    await processWalkthrough();
  };

  const retakeVideo = () => {
    setCapturedVideo(null);
    setShowPreview(false);
    setRecordingDuration(0);
    setCurrentPhaseIndex(0);
    setPhaseProgress(0);
  };

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const recordButtonStyle = useAnimatedStyle(() => ({
    transform: [{ scale: recordingPulse.value }],
  }));

  const progressBarStyle = useAnimatedStyle(() => ({
    width: `${phaseProgressAnim.value * 100}%`,
  }));

  const guidanceStyle = useAnimatedStyle(() => ({
    opacity: guidanceOpacity.value,
  }));

  if (!hasPermission) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.permissionContainer}>
          <Icon name='videocam-off' size={64} color={me.ink3} />
          <Text style={styles.permissionText}>
            {t(
              'walkthrough.cameraAndMic',
              'Allow camera and microphone access to record your walkthrough.'
            )}
          </Text>
          <TouchableOpacity
            style={styles.permissionButton}
            accessibilityRole='button'
            onPress={requestPermissions}
          >
            <Text style={styles.permissionButtonText}>
              {needsSettings
                ? t('walkthrough.openSettings', 'Open settings')
                : t('permissions.grantButton', 'Grant Permission')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole='button'
            onPress={() => (navigation as { goBack: () => void }).goBack()}
            style={{ padding: 16 }}
          >
            <Text style={{ color: me.brand, fontWeight: '600', fontSize: 16 }}>
              {t('common.cancel', 'Cancel')}
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.container}>
      {isFocused && !showPreview && (
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          facing='back'
          mode='video'
          enableTorch={torchOn}
        />
      )}

      {/* Header */}
      <SafeAreaView style={styles.header}>
        <TouchableOpacity
          style={styles.closeButton}
          onPress={() => (navigation as { goBack: () => void }).goBack()}
        >
          <Icon name='close' size={28} color='white' />
        </TouchableOpacity>

        <View style={styles.timerContainer}>
          <View style={styles.recordingIndicator}>
            {isRecording && (
              <View style={[styles.recordingDot, { backgroundColor: 'red' }]} />
            )}
            <Text style={styles.timerText}>
              {formatDuration(recordingDuration)} /{' '}
              {formatDuration(VideoService.MAX_DURATION)}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          style={styles.helpButton}
          onPress={() => setShowGuidance(!showGuidance)}
        >
          <Icon name='help-outline' size={28} color='white' />
        </TouchableOpacity>
      </SafeAreaView>

      {/* Guidance Overlay */}
      {showGuidance && isRecording && currentPhase && (
        <Reanimated.View style={[styles.guidanceOverlay, guidanceStyle]}>
          <View style={styles.guidanceCard}>
            <View style={styles.guidanceHeader}>
              <Text style={styles.phaseTitle}>{currentPhase.title}</Text>
              <Text style={styles.phaseTimer}>
                {formatDuration(phaseProgress)} /{' '}
                {formatDuration(currentPhase.duration)}
              </Text>
            </View>

            <View style={styles.progressBar}>
              <Reanimated.View
                style={[styles.progressFill, progressBarStyle]}
              />
            </View>

            <View style={styles.instructionsList}>
              {currentPhase.instructions.map((instruction, index) => (
                <View key={index} style={styles.instructionItem}>
                  {/* A neutral bullet, not a tick: these are things to do, and
                      a green check-circle on every line read as four already-
                      completed steps the moment recording started. */}
                  <Icon
                    name='fiber-manual-record'
                    size={8}
                    color={me.ink3}
                    style={styles.instructionBullet}
                  />
                  <Text style={styles.instructionText}>{instruction}</Text>
                </View>
              ))}
            </View>

            {(currentPhase.tips?.length ?? 0) > 0 && (
              <View style={styles.tipsContainer}>
                <Icon name='lightbulb-outline' size={20} color={me.accent} />
                <Text style={styles.tipText}>{currentPhase.tips?.[0]}</Text>
              </View>
            )}
          </View>

          {/* Phase indicators */}
          <View style={styles.phaseIndicators}>
            {phases.map((_, index) => (
              <View
                key={index}
                style={[
                  styles.phaseIndicator,
                  index === currentPhaseIndex && styles.phaseIndicatorActive,
                  index < currentPhaseIndex && styles.phaseIndicatorComplete,
                ]}
              />
            ))}
          </View>
        </Reanimated.View>
      )}

      {/* Recording Controls */}
      <View style={styles.controls}>
        {!isRecording ? (
          <>
            <TouchableOpacity style={styles.secondaryButton}>
              <Icon name='photo-library' size={28} color='white' />
            </TouchableOpacity>

            <TouchableOpacity onPress={startRecording}>
              <Reanimated.View style={[styles.recordButton, recordButtonStyle]}>
                <View style={styles.recordButtonInner} />
              </Reanimated.View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryButton}
              onPress={() => setTorchOn(!torchOn)}
            >
              <Icon
                name={torchOn ? 'flash-on' : 'flash-off'}
                size={28}
                color='white'
              />
            </TouchableOpacity>
          </>
        ) : (
          <>
            <View style={styles.secondaryButton} />

            <TouchableOpacity onPress={stopRecording}>
              <Reanimated.View style={[styles.recordButton, recordButtonStyle]}>
                <View
                  style={[styles.recordButtonInner, styles.recordButtonStop]}
                />
              </Reanimated.View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryButton}
              onPress={() => setShowGuidance(!showGuidance)}
            >
              <Icon name='info' size={28} color='white' />
            </TouchableOpacity>
          </>
        )}
      </View>

      {/* Video Preview Modal */}
      <Modal
        visible={showPreview && !!capturedVideo}
        animationType='slide'
        onRequestClose={() => setShowPreview(false)}
      >
        <View style={styles.previewContainer}>
          <SafeAreaView style={styles.previewHeader}>
            <Text style={styles.previewTitle}>Review Your Video</Text>
          </SafeAreaView>

          <ScrollView contentContainerStyle={styles.videoPreviewContainer}>
            <View style={styles.videoPlaceholder}>
              <Icon name='play-circle-outline' size={64} color={me.ink3} />
              <Text style={styles.videoInfo}>
                Duration: {formatDuration(recordingDuration)}
              </Text>
              <Text style={styles.videoInfo}>Quality: HD (720p)</Text>
            </View>
            <PhotoAnalysisNotice source='walkthrough' />
          </ScrollView>

          <View style={styles.previewActions}>
            <TouchableOpacity
              style={[styles.actionButton, styles.retakeButton]}
              disabled={isProcessing}
              onPress={retakeVideo}
            >
              <Icon name='refresh' size={24} color={me.ink3} />
              <Text style={styles.actionButtonText}>Retake</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionButton, styles.confirmButton]}
              onPress={processVideo}
              disabled={isProcessing}
            >
              {isProcessing ? (
                <Text style={styles.confirmButtonText}>Processing...</Text>
              ) : (
                <>
                  <Text style={styles.confirmButtonText}>
                    Send for analysis
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

export default VideoCaptureScreen;
