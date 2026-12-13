/** Most recently updated pending bids. An update does not imply homeowner interest. */
import { DashboardRetry } from './DashboardRetry';
import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { mobileApiClient } from '../../../utils/mobileApiClient';
import { styles } from './HotLeadsRail.styles';

interface ContractorBid {
  id: string;
  job_id: string;
  amount: number;
  status: string;
  created_at: string;
  updated_at: string | null;
  jobs?: {
    id?: string;
    title?: string;
    location?: string;
    budget?: number;
    updated_at?: string;
  } | null;
}

interface Props {
  contractorId?: string;
  onOpenJob: (jobId: string) => void;
  onSeeAll: () => void;
}

const HOT_WINDOW_HOURS = 24;
const MAX_ROWS = 3;

const fmtAmount = (n?: number): string => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  return `£${n.toLocaleString('en-GB', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
};

const freshness = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms)) return '';
  const hours = ms / (1000 * 60 * 60);
  if (hours < 1) return 'Just now';
  if (hours < 24) return `${Math.floor(hours)}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
};

const isHot = (iso: string | null | undefined): boolean => {
  if (!iso) return false;
  const ms = Date.now() - new Date(iso).getTime();
  return !Number.isNaN(ms) && ms < HOT_WINDOW_HOURS * 60 * 60 * 1000;
};

export const HotLeadsRail: React.FC<Props> = ({
  contractorId,
  onOpenJob,
  onSeeAll,
}) => {
  const {
    data: bids = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['contractor-bids', 'pending', contractorId],
    queryFn: async () => {
      const res = await mobileApiClient.get<{ bids: ContractorBid[] }>(
        '/api/contractor/bids?status=pending&limit=10'
      );
      return res.bids ?? [];
    },
  });

  const rows = useMemo(() => {
    return [...bids]
      .sort((a, b) => {
        const aTime = new Date(
          a.jobs?.updated_at || a.updated_at || a.created_at
        ).getTime();
        const bTime = new Date(
          b.jobs?.updated_at || b.updated_at || b.created_at
        ).getTime();
        return bTime - aTime;
      })
      .slice(0, MAX_ROWS);
  }, [bids]);

  const retry = isError ? (
    <DashboardRetry section='active bids' onRetry={refetch} />
  ) : null;
  if (isLoading || rows.length === 0) return retry;

  return (
    <View style={styles.section}>
      {retry}
      <TouchableOpacity
        onPress={onSeeAll}
        style={styles.headerRow}
        accessibilityRole='button'
        accessibilityLabel='See all active bids'
      >
        <Text style={styles.eyebrow}>Recent bids</Text>
        <Text style={styles.seeAll}>See all →</Text>
      </TouchableOpacity>

      {rows.map((row) => {
        const updated =
          row.jobs?.updated_at || row.updated_at || row.created_at;
        const age = freshness(updated);
        const amount = fmtAmount(row.amount);
        const title = row.jobs?.title || 'Job';
        const hot = isHot(updated);
        const subline = [
          row.jobs?.location,
          age && age !== 'Just now' ? `${age} ago` : age,
        ]
          .filter(Boolean)
          .join(' · ');
        return (
          <TouchableOpacity
            key={row.id}
            activeOpacity={0.85}
            onPress={() => onOpenJob(row.job_id)}
            style={[styles.row, hot && styles.rowHot]}
            accessibilityRole='button'
            accessibilityLabel={`${title} bid${amount ? ` for ${amount}` : ''}${subline ? `, ${subline}` : ''}`}
          >
            <View style={[styles.leftRail, hot && styles.leftRailHot]} />
            <View style={styles.rowBody}>
              <Text style={styles.rowTitle} numberOfLines={1}>
                {title}
                {amount ? ` · ${amount}` : ''}
              </Text>
              {!!subline && (
                <Text style={styles.rowSubtitle} numberOfLines={1}>
                  {subline}
                </Text>
              )}
            </View>
            <View style={[styles.pill, hot ? styles.pillHot : styles.pillCool]}>
              <Text
                style={[
                  styles.pillText,
                  hot ? styles.pillTextHot : styles.pillTextCool,
                ]}
              >
                Pending
              </Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

export default HotLeadsRail;
