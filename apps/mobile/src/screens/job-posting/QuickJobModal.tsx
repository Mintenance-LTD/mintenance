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
  const hint = isError
    ? 'Retry loading your properties to continue.'
    : !selectedProperty
      ? 'Choose a property to get started.'
      : !address
        ? 'Choose a property with an address.'
        : !selectedCategory
          ? 'Choose a job type under What.'
          : 'You can review the details before posting.';

  return (
    <Modal
      visible={visible}
      transparent
      animationType='slide'
      onRequestClose={onClose}
    >
      <View style={[styles.overlay, { paddingTop: insets.top + 12 }]}>
        <Pressable
          accessible={false}
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]}
          accessibilityViewIsModal
        >
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole='header'>
              What maintenance do you need?
            </Text>
            <TouchableOpacity
              onPress={onClose}
              accessibilityRole='button'
              accessibilityLabel='Close job setup'
              style={styles.close}
            >
              <Ionicons name='close' size={23} color={me.ink} />
            </TouchableOpacity>
          </View>
          <View style={styles.tabs}>
            {tabs.map((tab) => {
              const selected = activeSegment === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={[styles.tab, selected && styles.activeTab]}
                  accessibilityRole='tab'
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${tab.label}, ${tab.value}`}
                  onPress={() => step(tab.key)}
                >
                  <Text style={styles.tabLabel}>{tab.label}</Text>
                  <Text style={styles.value} numberOfLines={1}>
                    {tab.value}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <ScrollView
            ref={scroll}
            style={styles.panel}
            contentContainerStyle={styles.body}
          >
            {activeSegment === 'where' &&
              (isLoading ? (
                <View style={styles.notice}>
                  <ActivityIndicator color={me.brand2} />
                  <Text style={styles.hint}>Loading properties…</Text>
                </View>
              ) : isError ? (
                <View style={styles.notice}>
                  <Text style={styles.hint} accessibilityRole='alert'>
                    Couldn’t load your properties.
                  </Text>
                  <TouchableOpacity
                    disabled={isFetching}
                    style={styles.link}
                    accessibilityRole='button'
                    onPress={() => void refetch()}
                  >
                    <Text style={styles.tabLabel}>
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
          <Text style={styles.hint} accessibilityLiveRegion='polite'>
            {hint}
          </Text>
          <View style={styles.footer}>
            <TouchableOpacity
              onPress={reset}
              accessibilityRole='button'
              style={styles.link}
            >
              <Text style={styles.tabLabel}>Clear all</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={proceed}
              disabled={!ready}
              accessibilityState={{ disabled: !ready }}
              accessibilityRole='button'
              accessibilityLabel='Continue to job details'
              accessibilityHint={hint}
              style={[styles.next, ready && styles.enabled]}
            >
              <Text style={[styles.nextText, ready && styles.enabledText]}>
                Continue
              </Text>
              <Ionicons
                name='arrow-forward'
                size={20}
                color={ready ? me.onBrand : me.ink2}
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
    backgroundColor: 'rgba(15,32,26,0.46)',
    justifyContent: 'flex-end',
  },
  sheet: {
    height: '88%',
    maxHeight: 740,
    backgroundColor: me.bg,
    paddingHorizontal: 18,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 16,
  },
  title: {
    flex: 1,
    color: me.ink,
    fontFamily: me.font.display,
    fontSize: 22,
    letterSpacing: me.displayTracking,
  },
  close: {
    backgroundColor: me.surface,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabs: { flexDirection: 'row', gap: 6 },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderWidth: 1,
    borderColor: me.line,
    borderRadius: 12,
    backgroundColor: me.surface,
  },
  activeTab: { backgroundColor: me.brandSoft, borderColor: me.brand2 },
  tabLabel: { color: me.brand2, fontWeight: '700', fontSize: 14 },
  value: { color: me.ink2, fontSize: 12, maxWidth: '100%' },
  panel: { flex: 1 },
  body: { paddingBottom: 16 },
  notice: { alignItems: 'center', paddingTop: 36, gap: 10 },
  hint: {
    color: me.ink2,
    fontSize: 13,
    paddingVertical: 8,
    textAlign: 'center',
  },
  footer: {
    flexDirection: 'row',
    gap: 20,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  link: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 6 },
  next: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 50,
    backgroundColor: me.line,
    borderRadius: 14,
  },
  nextText: { fontSize: 16, fontWeight: '700', color: me.ink2 },
  enabled: { backgroundColor: me.brand2 },
  enabledText: { color: me.onBrand },
});
