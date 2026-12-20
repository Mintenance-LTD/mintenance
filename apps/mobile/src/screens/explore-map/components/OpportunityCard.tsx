import React, { useState } from 'react';
import {
  View,
  Text,
  Pressable,
  Image,
  StyleSheet,
  Modal,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatMilesFromKm } from '@mintenance/shared';
import {
  formatCurrency,
  formatCurrencyRange,
} from '../../../utils/formatCurrency';
import { me } from '../../../design-system/mint-editorial';
import type { JobMapItem } from '../viewmodels/ExploreMapViewModel';
import { styles as s, CATEGORY_MARKERS } from '../styles';
import { card as c } from '../carouselStyles';
import { budget, urgent } from '../results';
const STALE_AFTER_DAYS = 30;
function timeAgo(dateStr: string | null | undefined): string {
  if (!dateStr) return 'Recently posted';
  const parsed = new Date(dateStr).getTime();
  if (!Number.isFinite(parsed)) return 'Recently posted';
  const diff = Date.now() - parsed;
  if (diff < 0) return 'Recently posted';
  const mins = Math.floor(diff / 60000);
  if (mins === 0) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  // 2026-07-20 redesign: a raw "123d ago" read as "dead job" and actively
  // discouraged bids on listings that are still open. Past STALE_AFTER_DAYS
  // we state the thing that actually matters to a contractor — it's still
  // open — instead of an alarming day count. Recent jobs keep the precise
  // age, which is genuinely useful.
  if (days > STALE_AFTER_DAYS) return 'Still open';
  return `${days}d ago`;
}

export function OpportunityCard({
  job,
  distanceOrigin,
  coverage,
  onBid,
  onDetails,
  onShow,
}: {
  job: JobMapItem;
  distanceOrigin: string;
  coverage?: string | null;
  onBid: () => void;
  onDetails: () => void;
  onShow?: () => void;
}) {
  const [explain, setExplain] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const photo = job.photoUrl && job.photoUrl !== failed;
  const cat = CATEGORY_MARKERS[(job.category ?? 'general').toLowerCase()];
  const amount = budget(job);
  const price =
    job.budget_min && job.budget_max && job.budget_min !== job.budget_max
      ? formatCurrencyRange(job.budget_min, job.budget_max)
      : amount
        ? formatCurrency(amount)
        : 'Budget to discuss';
  return (
    <View style={c.wrap}>
      <Pressable
        onPress={onDetails}
        accessibilityRole='button'
        accessibilityLabel={'Open details for ' + job.title}
        accessibilityHint='Open job details'
        style={{ gap: 12 }}
      >
        <View style={[s.row, { gap: 12 }]}>
          <View
            style={[c.photo, urgent(job) && { backgroundColor: me.warnBg }]}
          >
            <Ionicons
              name={cat?.icon ?? 'construct'}
              color={urgent(job) ? me.warnFg : me.brand2}
              size={28}
            />
            {photo && job.photoUrl ? (
              <Image
                style={StyleSheet.absoluteFill}
                source={{ uri: job.photoUrl }}
                onError={() => setFailed(job.photoUrl)}
              />
            ) : null}
            {photo && job.photoCount > 1 ? (
              <View style={c.photoCount}>
                <Text style={[s.light, { fontSize: 11, fontWeight: '700' }]}>
                  1/{job.photoCount}
                </Text>
              </View>
            ) : null}
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <View style={[s.row, { flexWrap: 'wrap' }]}>
              <Text style={c.category}>
                {(job.category || 'general').replace(/_/g, ' ')}
              </Text>
              {urgent(job) && (
                <Text style={[c.category, { color: me.errFg }]}>Urgent</Text>
              )}
              {job.hasAiAssessment && (
                <Text style={s.caption}>AI assessed</Text>
              )}
            </View>
            <Text style={c.title} numberOfLines={2}>
              {job.title}
            </Text>
            <View style={[s.row, { gap: 4, flexWrap: 'wrap' }]}>
              <Ionicons name='navigate-outline' size={14} color={me.ink2} />
              <Text style={[s.caption, { flexShrink: 1 }]}>
                {formatMilesFromKm(job.distance)} · {timeAgo(job.created_at)}
              </Text>
            </View>
            <View style={[s.row, { gap: 4, flexWrap: 'wrap' }]}>
              <Text style={s.caption}>{distanceOrigin}</Text>
              {coverage !== undefined && (
                <Text
                  style={[
                    s.caption,
                    {
                      color: coverage ? me.brand2 : me.warnFg,
                      fontWeight: '700',
                    },
                  ]}
                >
                  {coverage ? '· In coverage' : '· Outside coverage'}
                </Text>
              )}
            </View>
          </View>
        </View>
      </Pressable>
      <View
        style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}
      >
        <Text style={c.stat}>{price}</Text>
        {job.matchScore != null && (
          <Pressable
            hitSlop={6}
            accessibilityLabel={'Explain ' + job.matchScore + '% match'}
            accessibilityRole='button'
            style={[s.row, c.tag, { gap: 5 }]}
            onPress={() => setExplain(true)}
          >
            <Ionicons name='sparkles' size={14} color={me.brand2} />
            <Text style={{ color: me.brand2, fontWeight: '700', fontSize: 13 }}>
              {job.matchScore}% match
            </Text>
            <Ionicons
              name='information-circle-outline'
              size={16}
              color={me.brand2}
            />
          </Pressable>
        )}
      </View>
      {explain && (
        <Modal
          animationType='slide'
          transparent
          visible
          onRequestClose={() => setExplain(false)}
        >
          <View style={s.modal}>
            <Pressable
              style={StyleSheet.absoluteFill}
              accessibilityRole='button'
              accessibilityLabel='Dismiss'
              onPress={() => setExplain(false)}
            />
            <View style={[s.sheet, { paddingBottom: 32 }]}>
              <ScrollView contentContainerStyle={{ gap: 14 }}>
                <View style={[s.row, { justifyContent: 'space-between' }]}>
                  <Text
                    accessibilityRole='header'
                    style={[s.title, { fontSize: 23, flexShrink: 1 }]}
                  >
                    Why {job.matchScore}% match?
                  </Text>
                  <Pressable
                    style={s.icon}
                    accessibilityRole='button'
                    accessibilityLabel='Close match details'
                    onPress={() => setExplain(false)}
                  >
                    <Ionicons name='close' size={24} color={me.ink} />
                  </Pressable>
                </View>
                <Text style={[s.caption, { fontSize: 15, lineHeight: 22 }]}>
                  This score helps you compare jobs. It starts at 50 and adds
                  points for your skills, city, the job budget, urgency and how
                  recently it was posted. The maximum is 100. Your chance of
                  winning a bid depends on the homeowner.
                </Text>
                <View
                  style={{
                    gap: 8,
                    backgroundColor: me.brandSoft,
                    padding: 16,
                    borderRadius: 16,
                  }}
                >
                  <Text style={s.title}>{job.title}</Text>
                  <Text style={s.text}>
                    {price} · {timeAgo(job.created_at)}
                  </Text>
                  <Text style={s.text}>
                    {formatMilesFromKm(job.distance)}{' '}
                    {distanceOrigin.toLowerCase()}
                  </Text>
                  {coverage !== undefined && (
                    <Text style={s.text}>
                      {coverage
                        ? 'In coverage · ' + coverage
                        : 'Outside your saved areas'}
                    </Text>
                  )}
                </View>
                <Text style={[s.caption, { fontSize: 14, lineHeight: 21 }]}>
                  Pins show approximate locations. Distances are straight-line
                  estimates. Check the scope and travel before pricing the work.
                </Text>
                <Pressable
                  accessibilityRole='button'
                  style={[s.action, s.dark]}
                  onPress={() => {
                    setExplain(false);
                    onDetails();
                  }}
                >
                  <Text style={[s.text, s.light]}>Review job details</Text>
                </Pressable>
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
      <View style={s.row}>
        {onShow && (
          <Pressable
            onPress={onShow}
            accessibilityRole='button'
            accessibilityLabel={'Show ' + job.title + ' on map'}
            style={[s.icon, { backgroundColor: me.bg2 }]}
          >
            <Ionicons name='map-outline' size={19} color={me.brand} />
          </Pressable>
        )}
        <Pressable accessibilityRole='button' style={c.btn} onPress={onDetails}>
          <Text style={s.text}>Details</Text>
          <Ionicons name='arrow-forward' size={16} color={me.ink} />
        </Pressable>
        <Pressable
          accessibilityRole='button'
          style={[c.btn, s.dark]}
          onPress={onBid}
        >
          <Ionicons name='flash' size={16} color={me.mint} />
          <Text style={[s.text, s.light]}>Quick Bid</Text>
        </Pressable>
      </View>
    </View>
  );
}
