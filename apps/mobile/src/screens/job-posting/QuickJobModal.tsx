/** Select a property, timing and trade before editing a job draft. */
import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Pressable,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../contexts/AuthContext';
import { mobileApiClient } from '../../utils/mobileApiClient';
import {
  QuickJobModalProps,
  SearchSegment,
  URGENCY_OPTIONS,
  JOB_CATEGORIES,
  Property,
} from './QuickJobSteps/types';
import { WherePanel } from './QuickJobSteps/WherePanel';
import { WhenPanel } from './QuickJobSteps/WhenPanel';
import { WhatPanel } from './QuickJobSteps/WhatPanel';
import { me } from '../../design-system/mint-editorial';

export const QuickJobModal: React.FC<QuickJobModalProps> = ({
  visible,
  onClose,
  onSearch,
}) => {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollView>(null);
  const [activeSegment, setActiveSegment] = useState<SearchSegment>('where');
  const [propertyId, setPropertyId] = useState<string>();
  const [selectedUrgency, setSelectedUrgency] = useState('not_urgent');
  const [selectedCategory, setSelectedCategory] = useState('');

  // 2026-05-26 audit-57 P2: previously direct-queried supabase with
  // `owner_id = user.id`, hiding shared properties that the user can
  // legitimately post jobs against (PropertyTeamService grants
  // create_job to manager and admin roles). Route through the
  // /api/properties endpoint with includeShared=create_job so
  // owner-rows + non-viewer team rows both surface. The endpoint
  // tags each row with `_role` for downstream UI hints — we don't
  // need that here since every returned row is one the user can
  // post against.
  const {
    data: properties,
    isLoading,
    isError,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['quick-job-properties', user?.id],
    queryFn: async () => {
      if (!user) return [];
      const res = await mobileApiClient.get<{ properties: Property[] }>(
        '/api/properties?includeShared=create_job'
      );
      const rows = res?.properties || [];
      // The API doesn't currently return property_name when reading
      // through the membership join — keep the alphabetic sort the
      // old query had so the WhereSelector list is deterministic.
      return [...rows].sort((a, b) =>
        (a.property_name || a.address || '').localeCompare(
          b.property_name || b.address || ''
        )
      );
    },
    enabled: !!user && visible,
    // Recheck on open, including immediately after adding a property.
    staleTime: 0,
  });

  const selectedProperty = properties?.find((p) => p.id === propertyId) ?? null;
  const address = selectedProperty?.address?.trim();
  const ready = !!address && !!selectedCategory && !isError;
  const step = (segment: SearchSegment) => {
    setActiveSegment(segment);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const reset = () => {
    setPropertyId(undefined);
    setSelectedUrgency('not_urgent');
    setSelectedCategory('');
    step('where');
  };
  const proceed = () => {
    if (!ready || !selectedProperty || !address) return;
    onSearch({
      propertyId: selectedProperty.id,
      propertyName: selectedProperty.property_name || 'My property',
      propertyAddress: address,
      category: selectedCategory,
      urgency: selectedUrgency,
    });
    reset();
    onClose();
  };
  const tabs = [
    {
      key: 'where',
      label: 'Where',
      value: selectedProperty?.property_name || address || 'Property',
    },
    {
      key: 'when',
      label: 'When',
      value:
        URGENCY_OPTIONS.find((o) => o.value === selectedUrgency)?.label ||
        'Flexible',
    },
    {
      key: 'what',
      label: 'What',
      value:
        JOB_CATEGORIES.find((c) => c.id === selectedCategory)?.label ||
        'Job type',
    },
  ] as const;
  return (
    <Modal
      visible={visible}
      transparent
      animationType='slide'
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityElementsHidden
          importantForAccessibility='no-hide-descendants'
        />
        <View style={styles.sheet} accessibilityViewIsModal>
          <ScrollView
            ref={scroll}
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={{ padding: 18 }}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.heading}>
              <Text style={styles.title} accessibilityRole='header'>
                Post a quick job
              </Text>
              <TouchableOpacity
                accessibilityLabel='Close job setup'
                accessibilityRole='button'
                style={styles.close}
                onPress={onClose}
              >
                <Ionicons name='close' size={22} color={me.ink} />
              </TouchableOpacity>
            </View>
            <View style={styles.steps}>
              {tabs.map(({ key, label, value }) => {
                const active = key === activeSegment;
                return (
                  <TouchableOpacity
                    key={key}
                    accessibilityRole='tab'
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={label + ", " + value}
                    onPress={() => step(key)}
                    style={[styles.step, active && styles.current]}
                  >
                    <Text style={[styles.label, active && styles.light]}>
                      {label}
                    </Text>
                    <Text
                      style={[styles.value, active && styles.light]}
                      numberOfLines={1}
                    >
                      {value}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {activeSegment === 'where' &&
              (isLoading ? (
                <View style={{ paddingVertical: 20 }}>
                  <ActivityIndicator color={me.brand2} />
                  <Text style={styles.label}>Loading properties…</Text>
                </View>
              ) : isError ? (
                <View style={{ paddingVertical: 20 }}>
                  <Text style={styles.label} accessibilityRole='alert'>
                    Couldn’t load your properties.
                  </Text>
                  <TouchableOpacity
                    disabled={isFetching}
                    style={{ minHeight: 44, justifyContent: "center" }}
                    accessibilityRole='button'
                    onPress={() => void refetch()}
                  >
                    <Text style={styles.label}>
                      {isFetching ? 'Retrying…' : 'Retry'}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <WherePanel
                  properties={properties}
                  selectedProperty={selectedProperty}
                  onSelect={(p) => {
                    setPropertyId(p.id);
                    step('when');
                  }}
                  onClose={onClose}
                />
              ))}
            {activeSegment === 'when' && (
              <WhenPanel
                selectedUrgency={selectedUrgency}
                onSelect={(value) => {
                  setSelectedUrgency(value);
                  step('what');
                }}
              />
            )}
            {activeSegment === 'what' && (
              <WhatPanel
                selectedCategory={selectedCategory}
                onSelect={setSelectedCategory}
              />
            )}
          </ScrollView>
          {selectedProperty && !address && (
            <Text accessibilityRole="alert" style={styles.label}>Add an address to this property before continuing.</Text>
          )}
          <View
            style={[styles.footer, { paddingBottom: Math.max(16, insets.bottom) }]}
          >
            <TouchableOpacity
              accessibilityRole='button'
              style={{ paddingVertical: 14 }}
              onPress={reset}
            >
              <Text style={styles.label}>Clear all</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole='button'
              accessibilityLabel='Continue to job details'
              accessibilityState={{ disabled: !ready }}
              disabled={!ready}
              style={[styles.next, !ready && { backgroundColor: me.bg2 }]}
              onPress={proceed}
            >
              <Text style={[styles.label, ready && styles.light]}>
                Continue
              </Text>
              <Ionicons
                name='arrow-forward'
                size={19}
                color={ready ? me.surface : me.ink2}
              />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};
const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(5,30,27,0.48)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '90%',
    backgroundColor: me.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    overflow: 'hidden',
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  title: {
    fontFamily: me.font.display,
    fontSize: 23,
    letterSpacing: -0.6,
    color: me.ink,
    flex: 1,
  },
  close: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: me.bg2,
    borderRadius: 22,
  },
  steps: {
    backgroundColor: me.bg2,
    padding: 4,
    borderRadius: 16,
    flexDirection: 'row',
  },
  step: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    borderRadius: 13,
    gap: 4,
  },
  current: { backgroundColor: me.forest },
  label: { fontSize: 15, color: me.ink, fontWeight: '600' },
  value: { fontSize: 12, color: me.ink2, maxWidth: '100%' },
  light: { color: me.surface },
  footer: {
    borderTopWidth: 1,
    borderTopColor: me.line2,
    flexDirection: 'row',
    padding: 16,
    alignItems: 'center',
    gap: 24,
  },
  next: {
    backgroundColor: me.brand,
    borderRadius: 15,
    flex: 1,
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
  },
});
