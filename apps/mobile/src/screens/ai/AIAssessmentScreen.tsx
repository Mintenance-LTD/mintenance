import {
  PhotoCheckDisabled,
  usePhotoChecksEnabled,
} from '../../services/assessmentPhotos';
import { PhotoAnalysisNotice } from '../../components/ai/PhotoAnalysisNotice';
import { type ObservationResult } from '../../components/ai/VisibleEvidenceCard';
import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Image,
  Alert,
  ViewStyle,
  StatusBar,
  AppState,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import { useMutation } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { ScreenHeader } from '../../components/shared';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PhotoFindings } from '../../components/ai/BuildingAssessmentCard';
import { preparePhotoDraft } from './photoJobDraft';
import { TwoLightCheck } from '../video-capture/TwoLightCheck';
import { removeTemporary } from '../../services/walkthrough/sampleSurface';
import { useAuth } from '../../contexts/AuthContext';
import type { RootStackParamList } from '../../navigation/types';
import { me } from '../../design-system/mint-editorial';
import {
  analyzeWithMintAI,
  photoCheckError,
  type AnalysisResult,
} from './analyzeWithMintAI';

export const AIAssessmentScreen: React.FC = () => {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const { t } = useTranslation();
  const { user } = useAuth();
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [result, setResult] = useState<
    AnalysisResult | ObservationResult | null
  >(null);
  const [analysisElapsedMs, setAnalysisElapsedMs] = useState(0);
  const focused = useIsFocused();
  const aiEnabled = usePhotoChecksEnabled();
  const [scanMode, setScanMode] = useState<'video' | 'light' | null>(null);
  const [requestingCamera, setRequestingCamera] = useState(false);
  const cameraRequest = useRef<symbol | null>(null);
  const scanPhoto = useRef<string | null>(null);

  function discardScanPhoto() {
    if (scanPhoto.current) removeTemporary(scanPhoto.current);
    scanPhoto.current = null;
  }

  useEffect(() => () => discardScanPhoto(), []);
  useEffect(() => {
    if (!focused) {
      setScanMode(null);
      setRequestingCamera(false);
    }
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') setScanMode(null);
    });
    return () => {
      cameraRequest.current = null;
      listener.remove();
    };
  }, [focused]);

  async function openScanner(mode: 'video' | 'light') {
    if (!focused || requestingCamera || scanMode) return;
    const id = Symbol('camera permission');
    cameraRequest.current = id;
    setRequestingCamera(true);
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (cameraRequest.current !== id) return;
      if (permission.status !== 'granted') {
        Alert.alert(
          'Camera access needed',
          'Allow camera access in Settings or choose a photo from Gallery.'
        );
        return;
      }
      if (AppState.currentState === 'active') setScanMode(mode);
    } catch {
      if (cameraRequest.current === id)
        Alert.alert(
          'Camera unavailable',
          'Try again or choose a photo from Gallery.'
        );
    } finally {
      if (cameraRequest.current === id) {
        cameraRequest.current = null;
        setRequestingCamera(false);
      }
    }
  }

  const analyzeMutation = useMutation({
    mutationFn: analyzeWithMintAI,
    onSuccess: (data) => {
      setResult(data);
    },
    retry: false,
  });

  // Tick the elapsed counter every second while analysis is pending.
  // Declared AFTER analyzeMutation so we don't hit a TDZ on the
  // `analyzeMutation.isPending` read (previous ordering tripped strict tsc).
  useEffect(() => {
    if (!analyzeMutation.isPending) {
      setAnalysisElapsedMs(0);
      return;
    }
    const started = Date.now();
    const interval = setInterval(() => {
      setAnalysisElapsedMs(Date.now() - started);
    }, 1000);
    return () => clearInterval(interval);
  }, [analyzeMutation.isPending]);

  const choosePhoto = async (source: 'camera' | 'gallery') => {
    if (!focused || requestingCamera || cameraRequest.current) return;
    const id = Symbol('photo picker');
    cameraRequest.current = id;
    setRequestingCamera(true);
    try {
      const camera = source === 'camera';
      const permission = camera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (cameraRequest.current !== id) return;
      if (permission.status !== 'granted') {
        Alert.alert(
          t(`permissions.${source}.title`),
          t(`permissions.${source}.message`)
        );
        return;
      }
      const options = { quality: 0.8, allowsEditing: true };
      const selection = camera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync({
            ...options,
            mediaTypes: ['images'],
          });
      if (cameraRequest.current !== id || selection.canceled) return;
      const uri = selection.assets?.[0]?.uri;
      if (!uri) throw new Error('Empty image selection');
      setImageUri(uri);
      setResult(null);
    } catch {
      if (cameraRequest.current === id)
        Alert.alert(
          'Photo unavailable',
          'Try again or choose a different photo source.'
        );
    } finally {
      if (cameraRequest.current === id) {
        cameraRequest.current = null;
        setRequestingCamera(false);
      }
    }
  };

  const handleCreateJob = () => {
    if (!user?.id || !imageUri) return;
    const photoDraftKey = preparePhotoDraft(user.id, imageUri, result);
    // A draft still needs the selected file after this screen closes.
    scanPhoto.current = null;
    navigation.navigate('Main', {
      screen: 'JobsTab',
      params: { screen: 'JobPosting', params: { photoDraftKey } },
    });
  };

  return (
    <SafeAreaView style={styles.container}>
      {focused && scanMode && (
        <Modal
          visible
          animationType='slide'
          onRequestClose={() => setScanMode(null)}
        >
          <TwoLightCheck
            startWithVideo={scanMode === 'video'}
            close={() => setScanMode(null)}
            onAssess={(uri) => {
              if (scanPhoto.current) return;
              scanPhoto.current = uri;
              setScanMode(null);
              setImageUri(uri);
              setResult(null);
            }}
          />
        </Modal>
      )}
      <StatusBar barStyle='dark-content' backgroundColor={me.bg2} />
      <ScreenHeader
        title='AI Assessment'
        showBack
        onBack={() => navigation.goBack()}
      />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
      >
        {!imageUri ? (
          <View style={styles.uploadSection}>
            <View style={styles.iconCircle}>
              <Ionicons name='camera-outline' size={48} color={me.ink2} />
            </View>
            <Text style={styles.uploadTitle}>
              {aiEnabled === false
                ? 'Add a property photo'
                : 'Analyze Property Damage'}
            </Text>
            <Text style={styles.uploadDescription}>
              {aiEnabled === false
                ? 'AI checks are not enabled. Choose a photo to start a job without analysis.'
                : 'Start with a clear, well-lit photo of the whole area. You can review the findings before posting a job.'}
            </Text>
            <View style={styles.buttonRow}>
              <Button
                variant='primary'
                onPress={() => void choosePhoto('camera')}
                disabled={requestingCamera}
                title='Take Photo'
                style={styles.actionBtn as ViewStyle}
              />
              <Button
                variant='secondary'
                onPress={() => void choosePhoto('gallery')}
                disabled={requestingCamera}
                title='Gallery'
                style={styles.actionBtn as ViewStyle}
              />
            </View>
            <View style={styles.scanActions}>
              <Button
                variant='primary'
                title='Scan a wall'
                fullWidth
                disabled={requestingCamera}
                onPress={() => openScanner('video')}
              />
              <Text style={styles.scanNote}>
                Scan slowly for up to 12 seconds. The silent video stays on this
                phone. Choose one photo to continue.
              </Text>
              <Button
                variant='secondary'
                title='Check a mark under two lights'
                fullWidth
                disabled={requestingCamera}
                onPress={() => openScanner('light')}
              />
            </View>
          </View>
        ) : (
          <>
            <Card variant='elevated' padding='sm' style={styles.imageCard}>
              <Image source={{ uri: imageUri }} style={styles.previewImage} />
              <Button
                disabled={analyzeMutation.isPending}
                variant='ghost'
                size='sm'
                onPress={() => {
                  analyzeMutation.reset();
                  discardScanPhoto();
                  setImageUri(null);
                  setResult(null);
                }}
                style={styles.retakeBtn}
              >
                Choose Different Photo
              </Button>
            </Card>

            {!result && !analyzeMutation.isPending && (
              <Card variant='elevated' padding='md' style={styles.resultCard}>
                {aiEnabled === false ? (
                  <Text style={styles.actionText}>
                    AI checks are not enabled. Your photo is ready to use in a
                    job.
                  </Text>
                ) : (
                  <PhotoAnalysisNotice
                    action={
                      analyzeMutation.isError
                        ? 'Retry photo check'
                        : 'Send for analysis'
                    }
                  />
                )}
                {aiEnabled !== false && !analyzeMutation.isError && (
                  <Button
                    variant='primary'
                    fullWidth
                    title='Send for analysis'
                    onPress={() => analyzeMutation.mutate(imageUri)}
                  />
                )}
              </Card>
            )}

            {analyzeMutation.isPending && (
              <Card variant='elevated' padding='md' style={styles.loadingCard}>
                <Ionicons name='sparkles' size={24} color={me.brand} />
                <Text style={styles.loadingText}>
                  {analysisElapsedMs < 10_000
                    ? 'Checking your photo…'
                    : analysisElapsedMs < 30_000
                      ? 'Still checking your photo…'
                      : 'This check is taking longer than usual. Keep this screen open.'}
                </Text>
              </Card>
            )}

            {result && (
              <Card variant='elevated' padding='md' style={styles.resultCard}>
                <PhotoFindings result={result} />
              </Card>
            )}
            {analyzeMutation.isError && !result && (
              <Card variant='elevated' padding='md' style={styles.resultCard}>
                <Text style={styles.actionText}>
                  {photoCheckError(analyzeMutation.error)} Your photo is still
                  selected.
                </Text>
                {aiEnabled !== false &&
                  !(analyzeMutation.error instanceof PhotoCheckDisabled) && (
                    <Button
                      variant='secondary'
                      title='Retry photo check'
                      onPress={() => analyzeMutation.mutate(imageUri)}
                    />
                  )}
              </Card>
            )}
            {!analyzeMutation.isPending && (
              <Button
                variant={result ? 'primary' : 'secondary'}
                fullWidth
                onPress={handleCreateJob}
                title={
                  result
                    ? 'Create job with this photo'
                    : 'Continue without analysis'
                }
                style={styles.createJobBtn as ViewStyle}
              />
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: me.bg2,
  },
  scrollView: { flex: 1 },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  uploadSection: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  iconCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: me.surface,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    ...me.shadow.card,
  },
  uploadTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: me.ink,
    marginBottom: 8,
  },
  uploadDescription: {
    fontSize: 15,
    color: me.ink2,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
    paddingHorizontal: 16,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  scanActions: {
    marginTop: 22,
    width: '100%',
    gap: 12,
  },
  scanNote: {
    fontSize: 14,
    lineHeight: 20,
    color: me.ink2,
    textAlign: 'center',
  },
  actionBtn: {
    minWidth: 140,
  },
  imageCard: {
    marginBottom: 16,
  },
  previewImage: {
    width: '100%',
    height: 220,
    borderRadius: 12,
  },
  retakeBtn: {
    alignSelf: 'center',
    marginTop: 8,
  },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  loadingText: {
    fontSize: 15,
    color: me.ink2,
  },
  resultCard: {
    marginBottom: 16,
  },
  resultHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  resultTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: me.ink,
  },
  resultRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: me.line,
  },
  resultLabel: {
    fontSize: 13,
    color: me.ink3,
  },
  resultValue: {
    fontSize: 15,
    fontWeight: '500',
    color: me.ink,
  },
  actionsCard: {
    marginBottom: 24,
  },
  actionsTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: me.ink,
    marginBottom: 12,
  },
  actionItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 8,
  },
  actionText: {
    fontSize: 13,
    color: me.ink2,
    flex: 1,
    lineHeight: 20,
  },
  createJobBtn: {
    marginTop: 8,
  },
});
