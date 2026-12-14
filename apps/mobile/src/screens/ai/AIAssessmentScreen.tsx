import { type ObservationResult } from '../../components/ai/VisibleEvidenceCard';
import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Image,
  Alert,
  ViewStyle,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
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

  const pickImage = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(
        t('permissions.gallery.title'),
        t('permissions.gallery.message')
      );
      return;
    }

    const pickerResult = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
      allowsEditing: true,
    });

    if (!pickerResult.canceled && pickerResult.assets[0]) {
      const uri = pickerResult.assets[0].uri;
      setImageUri(uri);
      setResult(null);
      analyzeMutation.mutate(uri);
    }
  };

  const takePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(
        t('permissions.camera.title'),
        t('permissions.camera.message')
      );
      return;
    }

    const pickerResult = await ImagePicker.launchCameraAsync({
      quality: 0.8,
      allowsEditing: true,
    });

    if (!pickerResult.canceled && pickerResult.assets[0]) {
      const uri = pickerResult.assets[0].uri;
      setImageUri(uri);
      setResult(null);
      analyzeMutation.mutate(uri);
    }
  };

  const handleCreateJob = () => {
    if (!user?.id || !imageUri) return;
    const photoDraftKey = preparePhotoDraft(user.id, imageUri, result);
    navigation.navigate('Main', {
      screen: 'JobsTab',
      params: { screen: 'JobPosting', params: { photoDraftKey } },
    });
  };

  return (
    <SafeAreaView style={styles.container}>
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
            <Text style={styles.uploadTitle}>Analyze Property Damage</Text>
            <Text style={styles.uploadDescription}>
              Start with a clear, well-lit photo of the whole area. You can
              review the findings before posting a job.
            </Text>
            <View style={styles.buttonRow}>
              <Button
                variant='primary'
                onPress={takePhoto}
                title='Take Photo'
                style={styles.actionBtn as ViewStyle}
              />
              <Button
                variant='secondary'
                onPress={pickImage}
                title='Gallery'
                style={styles.actionBtn as ViewStyle}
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
                  setImageUri(null);
                  setResult(null);
                }}
                style={styles.retakeBtn}
              >
                Choose Different Photo
              </Button>
            </Card>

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
                <Button
                  variant='secondary'
                  title='Retry photo check'
                  onPress={() => analyzeMutation.mutate(imageUri)}
                />
              </Card>
            )}
            {!analyzeMutation.isPending && (
              <Button
                variant='primary'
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
