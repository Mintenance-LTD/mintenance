import { jobSubmission } from '../../utils/jobSubmission';
import { uploadJobPhotos } from '../../utils/uploadJobPhotos';
import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Alert,
  Pressable,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { ModalStackParamList } from '../../navigation/types';
import { useAuth } from '../../contexts/AuthContext';
import { mobileApiClient } from '../../utils/mobileApiClient';
import { queryKeys } from '../../lib/queryClient';
import { JobService } from '../../services/JobService';
import { LocationService } from '../../services/LocationService';
import { me } from '../../design-system/mint-editorial';
import { usePhoneVerificationGate } from '../../hooks/usePhoneVerificationGate';
import { PhoneVerificationModal } from '../../components/verification/PhoneVerificationModal';
import { PhoneVerificationBanner } from '../../components/verification/PhoneVerificationBanner';
import { logger } from '../../utils/logger';
import type { Property } from '@mintenance/types';
import { styles } from './styles';

type Nav = NativeStackNavigationProp<ModalStackParamList, 'EmergencyJob'>;

interface EmergencyType {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  category: string;
  subcategory: string;
  title: string;
  // Tinted background per the design's emoji icons — we use Mint
  // colour tokens instead of literal hexes.
  tint: string;
  fg: string;
}

const TYPES: readonly EmergencyType[] = [
  {
    key: 'leak',
    label: 'Leak / flood',
    icon: 'water',
    category: 'plumbing',
    subcategory: 'leak',
    title: 'Emergency — leak / flood',
    tint: me.infoBg,
    fg: me.infoFg,
  },
  {
    key: 'no_heat',
    label: 'No heat / hot water',
    icon: 'snow',
    category: 'heating',
    subcategory: 'no_heat',
    title: 'Emergency — no heat / hot water',
    tint: me.brandSoft,
    fg: me.brand,
  },
  {
    key: 'power',
    label: 'Power loss',
    icon: 'flash',
    category: 'electrical',
    subcategory: 'power_loss',
    title: 'Emergency — power loss',
    tint: me.warnBg,
    fg: me.warnFg,
  },
  {
    key: 'locked_out',
    label: 'Locked out',
    icon: 'lock-closed',
    category: 'handyman',
    subcategory: 'lock',
    title: 'Emergency — locked out',
    tint: me.errBg,
    fg: me.errFg,
  },
  {
    key: 'window',
    label: 'Smashed window',
    icon: 'apps',
    category: 'carpentry',
    subcategory: 'window',
    title: 'Emergency — smashed window',
    tint: me.bg3,
    fg: me.ink2,
  },
];

// Property type uses `property_name` + optional `address`/`city`. Pick the
// best display string without leaking nullable types into the JSX.
const displayAddress = (p: Property | undefined): string => {
  if (!p) return 'Add a property first';
  if (p.address && p.address.trim()) return p.address;
  if (p.property_name && p.property_name.trim()) return p.property_name;
  return 'Untitled property';
};

interface Props {
  navigation: Nav;
  route: {
    params?: { propertyId?: string };
  };
}

export const EmergencyJobScreen: React.FC<Props> = ({ navigation, route }) => {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const initialPropertyId = route.params?.propertyId;
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const phoneVerification = usePhoneVerificationGate();

  const { data: properties = [] } = useQuery({
    queryKey: ['properties', user?.id],
    queryFn: async () => {
      const res = await mobileApiClient.get<{ properties: Property[] }>(
        '/api/properties'
      );
      return res.properties ?? [];
    },
    enabled: !!user,
  });

  const [selectedPropertyId, setSelectedPropertyId] = useState<
    string | undefined
  >(initialPropertyId);
  const selectedProperty = useMemo<Property | undefined>(
    () => properties.find((p) => p.id === selectedPropertyId) ?? properties[0],
    [properties, selectedPropertyId]
  );

  const selectedType = TYPES.find((t) => t.key === selectedKey);

  const handleTakePhoto = useCallback(async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Camera access',
          'Mint needs camera access to take an emergency photo. You can grant it in Settings.'
        );
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.75,
      });
      if (!result.canceled && result.assets?.[0]?.uri) {
        setPhotoUri(result.assets[0].uri);
      }
    } catch (err) {
      logger.warn('Emergency photo capture failed', { error: String(err) });
    }
  }, []);

  const submission =
    React.useRef(
      jobSubmission<{
        photos: string[];
        latitude?: number;
        longitude?: number;
      }>()
    );
  const postMutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async () => {
      if (!selectedType) throw new Error('Choose a repair first.');
      if (!user) throw new Error('You need to sign in first.');
      if (!selectedProperty) {
        throw new Error('Add a property first so contractors know where.');
      }
      const where = displayAddress(selectedProperty);
      const prepared = await submission.current(
        [user.id, selectedType.key, selectedProperty.id, where, photoUri],
        async () => {
          const photos = photoUri ? await uploadJobPhotos([photoUri]) : [];
          const fix = await LocationService.getCurrentLocation().catch(
            () => null
          );
          return { photos, latitude: fix?.latitude, longitude: fix?.longitude };
        }
      );
      return JobService.createJob({
        ...prepared,
        title: selectedType.title,
        description: photoUri
          ? `${selectedType.label}. Photo taken on-site at ${where}.`
          : `${selectedType.label}. Posted from the in-app emergency flow — homeowner needs a verified tradesperson on-site as soon as possible.`,
        location: where,
        homeownerId: user.id,
        category: selectedType.category,
        subcategory: selectedType.subcategory,
        urgency: 'emergency',
        ...(!prepared.photos.length
          ? { requirements: { contractor_before_photos: true } }
          : {}),
        property_id: selectedProperty.id,
      });
    },
    onSuccess: () => {
      // 2026-06-06 audit: refresh job lists so the new emergency job shows
      // on return without a manual pull-to-refresh.
      queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
      Alert.alert(
        'Job posted',
        'Check your jobs for responses from tradespeople.',
        [{ text: 'OK', onPress: () => navigation.goBack() }]
      );
    },
    onError: (err) => {
      // Homeowner phone-verification 403 → open the verify modal and
      // retry the post once verified (selection state is intact).
      if (phoneVerification.intercept(err, () => postMutation.mutate())) {
        return;
      }
      Alert.alert(
        'Couldn’t post',
        err instanceof Error
          ? err.message
          : 'Something went wrong — please try again, or call 999 if this is a life-safety emergency.'
      );
    },
  });

  const canPost =
    !!selectedType && !!selectedProperty && !postMutation.isPending;

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          accessibilityRole='button'
          accessibilityLabel='Close'
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Ionicons name='close' size={22} color={me.ink} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: Math.max(insets.bottom, 24) + 96,
        }}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.headline}>Emergency</Text>
        <Text style={styles.sub}>
          Request an urgent repair. Prices and response times vary. A response
          is not guaranteed.
        </Text>

        <View style={styles.honestNote}>
          <Ionicons
            name='information-circle-outline'
            size={16}
            color={me.warnFg}
          />
          <Text style={styles.honestNoteText}>
            Smell gas? Leave the building and call the gas emergency service
            immediately from outside. In England, Scotland and Wales call 0800
            111 999. In Northern Ireland call 0800 002 001. Do not wait for a
            tradesperson.
          </Text>
        </View>

        <PhoneVerificationBanner />

        <Text style={styles.sectionEyebrow}>What’s happening?</Text>
        <View style={styles.tileGrid}>
          {TYPES.map((t) => {
            const active = t.key === selectedKey;
            return (
              <Pressable
                key={t.key}
                onPress={() => setSelectedKey(t.key)}
                style={[styles.tile, active && styles.tileActive]}
                accessibilityRole='radio'
                accessibilityState={{ selected: active }}
                accessibilityLabel={t.label}
              >
                <View
                  style={[styles.tileIconWrap, { backgroundColor: t.tint }]}
                >
                  <Ionicons name={t.icon} size={20} color={t.fg} />
                </View>
                <Text style={styles.tileLabel}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.sectionEyebrow}>Where?</Text>
        <Pressable
          style={styles.propertyCard}
          onPress={() => {
            if (properties.length <= 1) return;
            // Cycle through properties on tap — keeps the flow one-thumb
            // simple. A picker modal would be richer but adds steps in
            // a time-critical surface.
            const idx = properties.findIndex(
              (p) => p.id === selectedProperty?.id
            );
            const next = properties[(idx + 1) % properties.length];
            if (next) setSelectedPropertyId(next.id);
          }}
          accessibilityRole='button'
          accessibilityLabel='Change property'
        >
          <Ionicons name='location' size={18} color={me.brand} />
          <View style={{ flex: 1 }}>
            <Text style={styles.propertyAddress} numberOfLines={1}>
              {displayAddress(selectedProperty)}
            </Text>
            {selectedProperty?.city ? (
              <Text style={styles.propertySub} numberOfLines={1}>
                {selectedProperty.city}
              </Text>
            ) : null}
          </View>
          {properties.length > 1 && (
            <Text style={styles.changeLink}>Change</Text>
          )}
        </Pressable>

        <Text style={styles.sectionEyebrow}>Photo (optional, fast)</Text>
        <View style={styles.captureRow}>
          <TouchableOpacity
            style={[styles.captureBtn, photoUri && styles.captureBtnDone]}
            onPress={handleTakePhoto}
            accessibilityRole='button'
            accessibilityLabel='Take a photo'
          >
            <Ionicons
              name={photoUri ? 'checkmark-circle' : 'camera'}
              size={18}
              color={me.ink}
            />
            <Text style={styles.captureBtnText}>
              {photoUri ? 'Photo ready' : 'Take photo'}
            </Text>
          </TouchableOpacity>
        </View>
        {photoUri ? (
          <Image source={{ uri: photoUri }} style={styles.preview} />
        ) : null}
      </ScrollView>

      <View
        style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}
      >
        <TouchableOpacity
          style={[styles.postBtn, !canPost && styles.postBtnDisabled]}
          disabled={!canPost}
          accessibilityState={{ disabled: !canPost }}
          onPress={() => postMutation.mutate()}
          accessibilityRole='button'
          accessibilityLabel='Post emergency job'
        >
          {postMutation.isPending ? (
            <ActivityIndicator color={me.onBrand} />
          ) : (
            <Text style={styles.postBtnText}>
              {selectedType
                ? `Post job — ${selectedType.label.toLowerCase()}`
                : 'Choose a repair first'}
            </Text>
          )}
        </TouchableOpacity>
        <Text style={styles.disclaimer}>
          If this is a life-safety emergency, dial 999 first.
        </Text>
      </View>
      <PhoneVerificationModal
        visible={phoneVerification.visible}
        onClose={phoneVerification.close}
        onVerified={phoneVerification.handleVerified}
      />
    </View>
  );
};

export default EmergencyJobScreen;
