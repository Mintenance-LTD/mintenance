import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Frame, Point } from '../../../components/map/streetProjection';
import { me } from '../../../design-system/mint-editorial';
import { urgent, budget } from '../results';
import { CATEGORY_MARKERS, styles as s } from '../styles';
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
        const amount = budget(job);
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
              s.pinWrap,
              { position: 'absolute', width: 90 },
              { left: left - 45, top: top - 48, zIndex: active ? 10 : 3 },
            ]}
          >
            <View style={[s.pin, active && s.activePin]}>
              <Ionicons
                name={
                  cluster
                    ? 'layers'
                    : (CATEGORY_MARKERS[
                        (job.category ?? 'general').toLowerCase()
                      ]?.icon ?? 'construct')
                }
                size={16}
                color={active ? me.mint : me.brand}
              />
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.1}
                style={[
                  s.text,
                  { fontSize: 13, flexShrink: 1 },
                  active && s.light,
                ]}
              >
                {cluster ? indexes.length : price}
              </Text>
              {urgent(job) && <View style={s.pinUrgency} />}
            </View>
            <View style={s.point} />
          </Pressable>
        );
      })}
    </>
  );
}
