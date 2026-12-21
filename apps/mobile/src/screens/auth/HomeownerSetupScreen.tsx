/** Save optional property preferences. A failed save keeps selections for retry. */
import React, { useCallback, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { mobileApiClient } from '../../utils/mobileApiClient';
import { logger } from '../../utils/logger';
import { useOnboardingTokens } from '../../hooks/useOnboardingTheme';

interface HomeownerSetupScreenProps {
  /** Called when the user submits or backs out — controls dismissal of the parent modal. */
  onComplete: () => void;
}

type PropertyType = 'house' | 'flat' | 'terrace' | 'bungalow';

interface PropertyTile {
  id: PropertyType;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
}

const PROPERTY_TILES: readonly PropertyTile[] = [
  { id: 'house', icon: 'home-outline', label: 'House' },
  { id: 'flat', icon: 'business-outline', label: 'Flat' },
  { id: 'terrace', icon: 'grid-outline', label: 'Terrace' },
  { id: 'bungalow', icon: 'home-sharp', label: 'Bungalow' },
];

const CONCERN_OPTIONS: readonly string[] = [
  'Boiler service',
  'Plumbing',
  'Garden',
  'Electrical',
  'Painting',
  'Cleaning',
];

export const HomeownerSetupScreen: React.FC<HomeownerSetupScreenProps> = ({
  onComplete,
}) => {
  const me = useOnboardingTokens();
  const styles = createStyles(me);
  const [propertyType, setPropertyType] = useState<PropertyType | null>(null);
  const [concerns, setConcerns] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveInFlight = useRef(false);

  const toggleConcern = useCallback((concern: string) => {
    setConcerns((prev) => {
      const next = new Set(prev);
      if (next.has(concern)) next.delete(concern);
      else next.add(concern);
      return next;
    });
  }, []);

  const handleFinish = useCallback(async () => {
    if (saveInFlight.current) return;
    saveInFlight.current = true;
    setSubmitting(true);
    setSaveError(null);
    try {
      await mobileApiClient.post('/api/homeowner/onboarding/complete', {
        propertyType: propertyType ?? undefined,
        concernTags: Array.from(concerns),
      });
      onComplete();
    } catch (err) {
      logger.warn('Homeowner setup save failed', { error: err });
      setSaveError(
        'Your choices could not be saved. Please try again, or skip setup for now.'
      );
    } finally {
      saveInFlight.current = false;
      setSubmitting(false);
    }
  }, [propertyType, concerns, onComplete]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          style={styles.backBtn}
          onPress={onComplete}
          disabled={submitting}
          accessibilityRole='button'
          accessibilityLabel='Skip setup for now'
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Ionicons name='close' size={20} color={me.ink2} />
        </TouchableOpacity>

        <Text style={styles.title} accessibilityRole='header'>
          Set up your home
        </Text>
        <Text style={styles.subtitle}>
          Choose your home type and any jobs you have in mind. You can skip this
          step.
        </Text>

        {/* Property type */}
        <Text style={styles.sectionEyebrow}>What kind of home?</Text>
        <View style={styles.propertyGrid}>
          {PROPERTY_TILES.map((tile) => {
            const active = propertyType === tile.id;
            return (
              <TouchableOpacity
                key={tile.id}
                style={[
                  styles.propertyTile,
                  active && styles.propertyTileActive,
                ]}
                onPress={() => setPropertyType(tile.id)}
                accessibilityRole='radio'
                accessibilityState={{ checked: active }}
                accessibilityLabel={`Property type: ${tile.label}`}
              >
                <Ionicons
                  name={tile.icon}
                  size={22}
                  color={active ? me.brand : me.ink2}
                />
                <Text
                  style={[
                    styles.propertyTileText,
                    active && styles.propertyTileTextActive,
                  ]}
                >
                  {tile.label}
                </Text>
                {active ? (
                  <Ionicons name='checkmark' size={14} color={me.brand} />
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Top concerns */}
        <Text style={styles.sectionEyebrow}>What’s first on your list?</Text>
        <View style={styles.concernChips}>
          {CONCERN_OPTIONS.map((concern) => {
            const on = concerns.has(concern);
            return (
              <TouchableOpacity
                key={concern}
                style={[styles.chip, on && styles.chipActive]}
                onPress={() => toggleConcern(concern)}
                accessibilityRole='checkbox'
                accessibilityState={{ checked: on }}
                accessibilityLabel={`Top concern: ${concern}`}
              >
                {on ? (
                  <Ionicons
                    name='checkmark'
                    size={14}
                    color={me.onBrand}
                    style={styles.chipCheck}
                  />
                ) : null}
                <Text style={[styles.chipText, on && styles.chipTextActive]}>
                  {concern}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        {saveError ? (
          <Text
            accessibilityRole='alert'
            accessibilityLiveRegion='polite'
            style={{ color: me.errFg, marginBottom: 12 }}
          >
            {saveError}
          </Text>
        ) : null}
        <TouchableOpacity
          style={[styles.primaryBtn, submitting && styles.primaryBtnDisabled]}
          onPress={handleFinish}
          activeOpacity={0.9}
          disabled={submitting}
          accessibilityRole='button'
          accessibilityLabel={saveError ? 'Retry saving setup' : 'Finish setup'}
        >
          <Text style={styles.primaryBtnText}>
            {submitting
              ? 'Saving…'
              : saveError
                ? 'Retry saving →'
                : 'Finish setup →'}
          </Text>
        </TouchableOpacity>
        {saveError ? (
          <TouchableOpacity
            onPress={onComplete}
            disabled={submitting}
            accessibilityRole='button'
            accessibilityLabel='Skip setup for now'
            style={{ paddingVertical: 12, alignItems: 'center' }}
          >
            <Text style={{ color: me.ink2 }}>Skip setup for now</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </SafeAreaView>
  );
};

export default HomeownerSetupScreen;

const createStyles = (me: ReturnType<typeof useOnboardingTokens>) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: me.bg,
    },
    scrollContent: {
      paddingHorizontal: 22,
      paddingTop: 8,
      paddingBottom: 24,
    },
    backBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: me.bg2,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 16,
    },
    title: {
      fontFamily: me.font.display,
      fontSize: 30,
      lineHeight: 34,
      color: me.ink,
      marginBottom: 4,
      letterSpacing: me.displayTracking,
    },
    subtitle: {
      fontSize: 14,
      color: me.ink2,
      marginBottom: 22,
    },
    // Section eyebrow
    sectionEyebrow: {
      fontSize: 11,
      fontWeight: '700',
      color: me.ink3,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
      marginBottom: 10,
    },
    // Property grid
    propertyGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 22,
    },
    propertyTile: {
      flexBasis: '48%',
      flexGrow: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 14,
      paddingHorizontal: 12,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: me.line,
      backgroundColor: me.surface,
    },
    propertyTileActive: {
      borderColor: me.brand,
      backgroundColor: me.brandSoft,
    },
    propertyTileText: {
      flex: 1,
      fontSize: 14,
      fontWeight: '600',
      color: me.ink2,
    },
    propertyTileTextActive: {
      color: me.ink,
    },
    // Concern chips
    concernChips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 16,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 14,
      minHeight: 44,
      paddingVertical: 9,
      borderRadius: 9999,
      backgroundColor: me.surface,
      borderWidth: 1,
      borderColor: me.line,
    },
    chipActive: {
      backgroundColor: me.brand,
      borderColor: me.brand,
    },
    chipCheck: {
      marginRight: 4,
    },
    chipText: {
      fontSize: 13,
      fontWeight: '600',
      color: me.ink2,
    },
    chipTextActive: {
      color: me.onBrand,
    },
    // Footer
    footer: {
      paddingHorizontal: 22,
      paddingTop: 12,
      paddingBottom: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: me.line,
      backgroundColor: me.bg,
    },
    primaryBtn: {
      minHeight: 52,
      borderRadius: 14,
      backgroundColor: me.brand,
      alignItems: 'center',
      justifyContent: 'center',
      ...me.shadow.btn,
    },
    primaryBtnDisabled: {
      opacity: 0.6,
    },
    primaryBtnText: {
      color: me.onBrand,
      fontSize: 15,
      fontWeight: '600',
      letterSpacing: 0.1,
    },
  });
