/**
 * DisputeScreen - Create and manage job disputes
 */
import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  Image,
  FlatList,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import { prepareJobPhoto } from '../services/prepareJobPhoto';
import type { JobsStackParamList } from '../navigation/types';
import { ScreenHeader, LoadingSpinner } from '../components/shared';
import { Banner } from '../components/ui/Banner';
import { mobileApiClient as apiClient } from '../utils/mobileApiClient';
import { supabase } from '../config/supabase';
import { useAuth } from '../contexts/AuthContext';
import { logger } from '../utils/logger';
import { me } from '../design-system/mint-editorial';
import { styles } from './DisputeScreen.styles';

interface DisputeScreenParams {
  jobId: string;
  jobTitle: string;
}

interface Props {
  route: RouteProp<{ Dispute: DisputeScreenParams }, 'Dispute'>;
  navigation: NativeStackNavigationProp<JobsStackParamList, 'Dispute'>;
}

// Keep completed uploads stable when a submission must be retried.
async function uploadDisputeEvidence(
  jobId: string,
  userId: string,
  assets: ImagePicker.ImagePickerAsset[],
  uploaded: Map<string, string>
): Promise<string[]> {
  const evidence: string[] = [];
  for (let i = 0; i < assets.length; i++) {
    const asset = assets[i]!;
    const cacheKey = `${userId}:${jobId}:${asset.uri}`;
    const cached = uploaded.get(cacheKey);
    if (cached) {
      evidence.push(cached);
      continue;
    }
    let preparedUri: string | undefined;
    try {
      preparedUri = await prepareJobPhoto(asset);
      const filePath = `${jobId}/disputes/${userId}/${Date.now()}-${i}.jpg`;
      const buf = await new File(preparedUri).arrayBuffer();
      const { error: upErr } = await supabase.storage
        .from('job-attachments')
        .upload(filePath, buf, {
          contentType: 'image/jpeg',
          upsert: false,
        });
      if (upErr) {
        throw new Error('Evidence upload failed');
      }
      const reference = `job-attachments:${filePath}`;
      uploaded.set(cacheKey, reference);
      evidence.push(reference);
    } catch (error) {
      logger.warn('Dispute evidence upload failed', {
        index: i,
        message:
          error instanceof Error ? error.message : 'Storage upload failed',
      });
      throw new Error(
        'Some evidence could not be uploaded. Your dispute has not been submitted. Please retry.'
      );
    } finally {
      if (preparedUri) {
        await FileSystem.deleteAsync(preparedUri, { idempotent: true }).catch(
          () => {}
        );
      }
    }
  }
  return evidence;
}

const DISPUTE_REASONS = [
  {
    id: 'quality',
    label: 'Work Quality',
    icon: 'construct-outline' as const,
    iconColor: me.accent,
    iconBg: me.warnBg,
  },
  {
    id: 'incomplete',
    label: 'Incomplete Work',
    icon: 'alert-circle-outline' as const,
    iconColor: me.errFg,
    iconBg: me.errBg,
  },
  {
    id: 'damage',
    label: 'Property Damage',
    icon: 'warning-outline' as const,
    iconColor: me.errFg,
    iconBg: me.errBg,
  },
  {
    id: 'timeline',
    label: 'Timeline Violation',
    icon: 'time-outline' as const,
    iconColor: '#3B82F6',
    iconBg: '#DBEAFE',
  },
  {
    id: 'communication',
    label: 'Communication',
    icon: 'chatbubble-outline' as const,
    iconColor: '#8B5CF6',
    iconBg: '#EDE9FE',
  },
  {
    id: 'pricing',
    label: 'Pricing Dispute',
    icon: 'cash-outline' as const,
    iconColor: me.brand,
    iconBg: me.brandSoft,
  },
  {
    id: 'other',
    label: 'Other',
    icon: 'ellipsis-horizontal-outline' as const,
    iconColor: me.ink2,
    iconBg: me.bg2,
  },
];

export const DisputeScreen: React.FC<Props> = ({ route, navigation }) => {
  const { jobId, jobTitle } = route.params;
  const { user } = useAuth();
  const inFlight = useRef(false);
  const scrollRef = useRef<ScrollView>(null);
  const descriptionY = useRef(0);
  const uploadedEvidence = useRef(new Map<string, string>());
  const [selectedReason, setSelectedReason] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<
    ImagePicker.ImagePickerAsset[]
  >([]);

  const handleAddEvidence = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(
        'Permission Required',
        'Please allow photo access to attach evidence.'
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 0.7,
    });
    if (!result.canceled) {
      setAttachments((prev) => [...prev, ...result.assets].slice(0, 6));
    }
  };

  const removeAttachment = (uri: string) => {
    setAttachments((prev) => prev.filter((a) => a.uri !== uri));
  };

  const handleSubmit = async () => {
    if (inFlight.current) return;
    setFormError(null);
    if (!selectedReason) {
      setFormError('Please select a reason for the dispute.');
      return;
    }
    if (description.trim().length < 20) {
      setFormError(
        'Please provide at least 20 characters describing the issue.'
      );
      return;
    }

    if (!user?.id) {
      setFormError('Please sign in again before submitting a dispute.');
      return;
    }
    if (description.trim().length > 10000) {
      setFormError('Please keep the description within 10,000 characters.');
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    try {
      const escrowResponse = await apiClient.get<{
        escrow: { id: string; status: string } | null;
      }>(`/api/jobs/${jobId}/escrow`);

      // 2026-06-06 audit: GET /api/jobs/[id]/escrow returns { escrow: null }
      // (not a 404) when no escrow row exists, so reading .escrow.id below
      // threw "Cannot read property 'id' of null" — surfaced only as a
      // generic "Failed to submit dispute". Guard with a clear message.
      if (!escrowResponse?.escrow?.id) {
        setFormError(
          'No payment was found for this job. A dispute can only be raised once a payment is held for release.'
        );
        setSubmitting(false);
        return;
      }

      if (
        !['held', 'awaiting_homeowner_approval'].includes(
          escrowResponse.escrow.status
        )
      ) {
        setFormError(
          escrowResponse.escrow.status === 'disputed'
            ? 'A dispute is already open for this job. View the dispute record for updates.'
            : 'This payment is no longer held for release, so a new payment dispute cannot be opened. View the dispute record or contact support about any further problem.'
        );
        return;
      }

      // 2026-05-24 audit-27 P1: was `evidenceUris` (silently dropped by
      // route's Zod) of local file:// URIs (unusable for admin review).
      // Store private object references; authorized readers receive fresh links.
      const evidence = user?.id
        ? await uploadDisputeEvidence(
            jobId,
            user.id,
            attachments,
            uploadedEvidence.current
          )
        : [];
      const result = await apiClient.post<{
        disputeId: string;
        disputeRecordId: string;
      }>('/api/disputes/create', {
        escrowId: escrowResponse.escrow.id,
        reason: selectedReason,
        description: description.trim(),
        priority: 'medium',
        evidence,
      });
      if (
        result?.disputeId !== escrowResponse.escrow.id ||
        !result?.disputeRecordId
      ) {
        throw new Error('The dispute could not be confirmed. Please retry.');
      }
      Alert.alert(
        'Dispute Submitted',
        'Your dispute has been submitted. It is awaiting review.',
        [
          {
            text: 'View dispute',
            onPress: () =>
              navigation.replace('DisputeDetails', {
                escrowId: result.disputeId,
              }),
          },
        ]
      );
    } catch (error) {
      logger.error('Failed to submit dispute', error);
      setFormError(
        error instanceof Error && error.message.startsWith('Some evidence')
          ? error.message
          : 'The dispute could not be confirmed. Please retry.'
      );
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScreenHeader
        title='Raise Dispute'
        showBack
        onBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps='handled'
          keyboardDismissMode='on-drag'
        >
          <Banner message={formError ?? ''} variant='error' />

          <View style={styles.jobCard}>
            <View style={styles.jobIconWrap}>
              <Ionicons name='briefcase-outline' size={18} color='#3B82F6' />
            </View>
            <Text style={styles.jobTitle} numberOfLines={1}>
              {jobTitle}
            </Text>
          </View>

          <Text style={styles.sectionTitle}>What is the issue?</Text>
          <View style={styles.reasonGrid}>
            {DISPUTE_REASONS.map((reason) => (
              <TouchableOpacity
                key={reason.id}
                style={[
                  styles.reasonCard,
                  selectedReason === reason.id && styles.reasonCardSelected,
                ]}
                disabled={submitting}
                onPress={() => setSelectedReason(reason.id)}
                accessibilityRole='button'
                accessibilityLabel={`Dispute reason: ${reason.label}`}
                accessibilityState={{ selected: selectedReason === reason.id }}
                activeOpacity={0.7}
              >
                <View
                  style={[
                    styles.reasonIconWrap,
                    { backgroundColor: reason.iconBg },
                  ]}
                >
                  <Ionicons
                    name={reason.icon}
                    size={22}
                    color={reason.iconColor}
                  />
                </View>
                <Text
                  style={[
                    styles.reasonLabel,
                    selectedReason === reason.id && styles.reasonLabelSelected,
                  ]}
                >
                  {reason.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.sectionTitle}>Describe the issue</Text>
          <TextInput
            onLayout={(event) => {
              descriptionY.current = event.nativeEvent.layout.y;
            }}
            onFocus={() =>
              scrollRef.current?.scrollTo({
                y: Math.max(0, descriptionY.current - 40),
                animated: true,
              })
            }
            style={styles.descriptionInput}
            accessibilityLabel='Describe the dispute'
            maxLength={10000}
            editable={!submitting}
            multiline
            numberOfLines={6}
            placeholder='Please describe the issue in detail. Include any relevant dates, communications, or evidence...'
            placeholderTextColor={me.ink3}
            value={description}
            onChangeText={setDescription}
            textAlignVertical='top'
          />
          <Text style={styles.charCount}>
            {description.length}/10,000 characters (min 20)
          </Text>

          {/* Evidence Attachment */}
          <Text style={styles.sectionTitle}>Attach Evidence</Text>
          {attachments.length > 0 && (
            <FlatList
              data={attachments}
              horizontal
              keyExtractor={(item) => item.uri}
              showsHorizontalScrollIndicator={false}
              style={styles.thumbList}
              renderItem={({ item }) => (
                <View style={styles.thumbWrap}>
                  <Image source={{ uri: item.uri }} style={styles.thumb} />
                  <TouchableOpacity
                    style={styles.thumbRemove}
                    disabled={submitting}
                    onPress={() => removeAttachment(item.uri)}
                    accessibilityRole='button'
                    accessibilityLabel='Remove attached photo'
                  >
                    <Ionicons name='close-circle' size={20} color={me.errFg} />
                  </TouchableOpacity>
                </View>
              )}
            />
          )}
          <TouchableOpacity
            style={styles.evidenceButton}
            onPress={handleAddEvidence}
            disabled={submitting || attachments.length >= 6}
            accessibilityRole='button'
            accessibilityLabel={
              attachments.length === 0
                ? 'Add evidence photos'
                : `${attachments.length} of 6 photos added, add more`
            }
          >
            <Ionicons name='camera-outline' size={20} color={me.ink2} />
            <Text style={styles.evidenceButtonText}>
              {attachments.length === 0
                ? 'Add Photos'
                : `${attachments.length}/6 photos added`}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.submitButton,
              submitting && styles.submitButtonDisabled,
            ]}
            onPress={handleSubmit}
            disabled={submitting}
            accessibilityRole='button'
            accessibilityLabel='Submit dispute'
            accessibilityState={{ disabled: submitting }}
          >
            {submitting ? (
              <LoadingSpinner />
            ) : (
              <>
                <Ionicons name='shield-outline' size={20} color={me.onBrand} />
                <Text style={styles.submitButtonText}>Submit Dispute</Text>
              </>
            )}
          </TouchableOpacity>

          <Text style={styles.disclaimer}>
            Submitted disputes await review. Keep your supporting evidence and
            check the dispute status for updates.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

// Styles extracted to ./DisputeScreen.styles (2026-06-06) to keep this
// screen under the 500-line cap after adding the null-escrow guard.
