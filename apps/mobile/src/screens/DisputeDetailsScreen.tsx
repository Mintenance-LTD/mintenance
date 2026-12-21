import { useJobReturn } from '../navigation/useJobReturn';
import React, { useCallback, useRef, useState } from 'react';
import {
  Alert,
  Linking,
  ScrollView,
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { ScreenHeader, LoadingSpinner, ErrorView } from '../components/shared';
import type { JobsStackParamList } from '../navigation/types';
import {
  disputeStatement,
  readDispute,
  safeEvidenceUrl,
} from '../services/DisputeReader';
import { me } from '../design-system/mint-editorial';
import {
  CONTRACTOR_DISPUTE_TITLE,
  CONTRACTOR_DISPUTE_NEXT_STEP,
} from '@mintenance/shared';

function Statement({ text }: { text: string }) {
  const fields =
    /^\[Outcome wanted: ([^\]\r\n]+)\]\r?\n\[Issue: ([^\]\r\n]+)\]\r?\n\r?\n([\s\S]+)$/.exec(
      text
    );
  if (!fields)
    return (
      <Text selectable style={styles.body}>
        {text}
      </Text>
    );
  return (
    <>
      <Text style={styles.field}>Outcome wanted</Text>
      <Text selectable style={styles.body}>
        {fields[1]}
      </Text>
      <Text style={styles.field}>Issue</Text>
      <Text style={styles.body}>{fields[2]}</Text>
      <Text selectable style={styles.body}>
        {fields[3]}
      </Text>
    </>
  );
}
interface Props {
  route: RouteProp<JobsStackParamList, 'DisputeDetails'>;
  navigation: NativeStackNavigationProp<JobsStackParamList, 'DisputeDetails'>;
}

export function DisputeDetailsScreen({ route, navigation }: Props) {
  const { user } = useAuth();
  const back = useJobReturn(navigation, route.params.returnToTab, () =>
    navigation.goBack()
  );
  const opening = useRef(false);
  const [openingEvidence, setOpeningEvidence] = useState(false);
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: [
      'dispute-record',
      user?.id,
      route.params.escrowId,
      route.params.jobId,
    ],
    queryFn: ({ signal }) => readDispute(route.params, signal),
    enabled: !!user?.id,
    retry: false,
    gcTime: 5 * 60 * 1000,
    staleTime: 30 * 1000,
  });
  const contextKey = `${user?.id}:${route.params.escrowId}:${route.params.jobId}`;
  const currentContext = useRef(contextKey);
  currentContext.current = contextKey;
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      if (user?.id) void refetch();
      return () => {
        focused.current = false;
      };
    }, [refetch, user?.id])
  );

  const openEvidence = async (index: number) => {
    if (opening.current || !data || !user?.id) return;
    opening.current = true;
    setOpeningEvidence(true);
    const readerContext = contextKey;
    try {
      // Refresh authorization and expiry before leaving the app. Never open the cached URL.
      const fresh = await refetch({ throwOnError: true });
      if (!focused.current || currentContext.current !== readerContext) return;
      const item = fresh.data?.dispute_evidence[index];
      const url = safeEvidenceUrl(item?.url ?? null);
      if (!url) throw new Error('Unavailable evidence');
      await Linking.openURL(url);
    } catch {
      if (focused.current && currentContext.current === readerContext)
        Alert.alert(
          'Evidence unavailable',
          'Unable to open this evidence. Please retry. If it remains unavailable, contact support.'
        );
    } finally {
      opening.current = false;
      setOpeningEvidence(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScreenHeader title='Dispute details' onBackPress={back} />
      {!user?.id ? (
        <Text style={styles.body}>Please sign in to view this dispute.</Text>
      ) : isFetching && !data ? (
        <LoadingSpinner message='Loading dispute…' />
      ) : error ? (
        <ErrorView
          message='Unable to load this dispute. Check your connection and access, then retry.'
          onRetry={() => {
            void refetch();
          }}
        />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {!data ? (
            <Text style={styles.body}>
              No dispute record is available for this payment.
            </Text>
          ) : (
            <>
              <View
                style={[
                  styles.card,
                  {
                    backgroundColor:
                      data.status === 'disputed' && !data.archived
                        ? me.warnBg
                        : me.bg2,
                  },
                ]}
              >
                <Text style={styles.heading}>
                  {data.archived
                    ? 'Retained dispute record'
                    : data.status === 'disputed'
                      ? CONTRACTOR_DISPUTE_TITLE
                      : 'Dispute record'}
                </Text>
                {!data.archived && data.status === 'disputed' && (
                  <>
                    <Text style={styles.body}>Payment release is paused.</Text>
                    {user.role === 'contractor' && (
                      <Text style={styles.body}>
                        {CONTRACTOR_DISPUTE_NEXT_STEP}
                      </Text>
                    )}
                  </>
                )}
                {(data.archived || data.status !== 'disputed') && (
                  <Text style={styles.body}>
                    {data.archived
                      ? 'Archived'
                      : (
                          data.dispute_record_status ?? 'Awaiting review'
                        ).replace(/_/g, ' ')}
                  </Text>
                )}
                {data.archived && (
                  <Text style={styles.body}>
                    This is a retained record. Archived does not mean the
                    dispute was resolved.
                  </Text>
                )}
              </View>
              <View style={styles.card}>
                <Text style={styles.heading}>Reason</Text>
                <Text style={styles.body}>
                  {data.dispute_reason
                    ?.replace(/_/g, ' ')
                    .replace(/^./, (first) => first.toUpperCase()) ??
                    'Not recorded'}
                </Text>
                <Text style={styles.heading}>Statement</Text>
                <Statement text={disputeStatement(data.description)} />
              </View>
              <View style={styles.card}>
                <Text style={styles.heading}>Resolution</Text>
                <Text style={styles.body}>
                  {data.resolution ?? 'No resolution recorded.'}
                </Text>
              </View>
              <Text style={styles.heading}>Supporting evidence</Text>
              {!data.dispute_evidence.length && (
                <Text style={styles.body}>No attachments recorded.</Text>
              )}
              {data.dispute_evidence.map((item, index) =>
                safeEvidenceUrl(item.url) ? (
                  <TouchableOpacity
                    key={index}
                    style={styles.button}
                    accessibilityRole='button'
                    accessibilityLabel={`Open ${item.label}`}
                    disabled={openingEvidence}
                    accessibilityState={{ disabled: openingEvidence }}
                    onPress={() => {
                      void openEvidence(index);
                    }}
                  >
                    <Text style={styles.buttonText}>
                      {item.label} · Open attachment
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <Text key={index} style={styles.body}>
                    {item.label} is unavailable. Refresh to retry.
                  </Text>
                )
              )}
            </>
          )}
          <TouchableOpacity
            style={styles.button}
            accessibilityRole='button'
            onPress={() => {
              void refetch();
            }}
          >
            <Text style={styles.buttonText}>Refresh dispute</Text>
          </TouchableOpacity>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: me.bg },
  content: { padding: 16, gap: 12 },
  card: { padding: 18, backgroundColor: me.surface, borderRadius: 18, gap: 8 },
  field: { color: me.brand2, fontSize: 13, fontWeight: '600' },
  heading: { fontSize: 18, fontWeight: '600', color: me.ink },
  body: { fontSize: 16, lineHeight: 24, color: me.ink2 },
  button: {
    minHeight: 48,
    justifyContent: 'center',
    padding: 14,
    backgroundColor: me.brandSoft,
    borderRadius: 12,
  },
  buttonText: {
    textAlign: 'center',
    color: me.brand2,
    fontSize: 16,
    fontWeight: '600',
  },
});
