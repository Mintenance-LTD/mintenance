import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Frame, Point } from '../../../components/map/streetProjection';
import { me } from '../../../design-system/mint-editorial';
import { CATEGORY_MARKERS, styles } from '../styles';
import type { JobMapItem } from '../viewmodels/discoverRowMapper';

interface Props {
  jobs: JobMapItem[];
  activeIndex: number;
  position: (point: Point) => { left: number; top: number };
  frame: Frame;
  onSelect: (index: number, cluster: boolean) => void;
}

// Cluster in screen space so that a selected job always remains tappable.
// Cycle collocated jobs even when zooming can't separate their coordinates.
export function StagingJobPins({
  jobs,
  activeIndex,
  position,
  frame,
  onSelect,
}: Props) {
  const groups: { left: number; top: number; indexes: number[] }[] = [];
  for (let i = 0; i < jobs.length; i++) {
    const index = (activeIndex + i) % jobs.length;
    const job = jobs[index];
    if (
      !job ||
      !Number.isFinite(job.latitude) ||
      !Number.isFinite(job.longitude)
    )
      continue;
    const { left, top } = position(job);
    if (left < 0 || left > frame.width || top < 0 || top > frame.height)
      continue;
    const group = groups.find(
      (g) => Math.abs(g.left - left) < 88 && Math.abs(g.top - top) < 48
    );
    if (group) group.indexes.push(index);
    else groups.push({ left, top, indexes: [index] });
  }
  return (
    <>
      {groups.map(({ left, top, indexes }) => {
        const first = indexes[0];
        if (first === undefined) return null;
        const job = jobs[first];
        if (!job) return null;
        const active = first === activeIndex;
        const cluster = indexes.length > 1;
        const amount = job.budget_max ?? job.budget_min ?? job.budget;
        const urgent = job.urgency === 'emergency' || job.urgency === 'urgent';
        const price =
          amount && amount > 0
            ? '\u00a3' + Number(amount.toFixed(2)).toLocaleString('en-GB')
            : 'Quote';
        return (
          <Pressable
            key={job.id}
            testID={'android-job-pin-' + job.id}
            accessibilityRole='button'
            accessibilityLabel={
              cluster
                ? 'Explore ' + indexes.length + ' nearby jobs'
                : 'Select ' + job.title
            }
            onPress={() =>
              onSelect(
                active && cluster ? (indexes[1] ?? first) : first,
                cluster
              )
            }
            style={[
              s.wrap,
              { left: left - 45, top: top - 48, zIndex: active ? 10 : 3 },
            ]}
          >
            <View style={[s.pin, active && s.active]}>
              <Ionicons
                name={
                  cluster
                    ? 'layers'
                    : (CATEGORY_MARKERS[
                        (job.category ?? 'general').toLowerCase()
                      ]?.icon ?? 'construct')
                }
                size={16}
                color={active ? me.brandSoft : me.brand2}
              />
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.1}
                style={[s.text, active && { color: me.onBrand }]}
              >
                {cluster ? indexes.length : price}
              </Text>
              {urgent && <View style={styles.urgentDot} />}
            </View>
            <View style={[styles.markerArrow, { borderTopColor: me.ink }]} />
          </Pressable>
        );
      })}
    </>
  );
}
const s = StyleSheet.create({
  wrap: {
    position: 'absolute',
    width: 90,
    height: 48,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  pin: {
    paddingHorizontal: 9,
    minHeight: 36,
    borderRadius: 24,
    borderColor: me.ink,
    borderWidth: 1.5,
    backgroundColor: me.surface,
    flexDirection: 'row',
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  active: {
    backgroundColor: me.ink,
    borderColor: me.surface,
    borderWidth: 2.5,
    minHeight: 42,
    ...me.shadow.card,
  },
  text: { flexShrink: 1, fontSize: 13, fontWeight: '700', color: me.ink },
});
