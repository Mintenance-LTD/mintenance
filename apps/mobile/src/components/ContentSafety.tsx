import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  Text,
  TextInput,
  View,
  StyleSheet,
} from 'react-native';
import {
  safetyReasons,
  safetyHistorySchema,
  type SafetyHistory,
  type SafetyKind,
} from '@mintenance/api-contracts';
import { mobileApiClient } from '../utils/mobileApiClient';

const styles = StyleSheet.create({
  row: { paddingHorizontal: 14, paddingVertical: 4, backgroundColor: '#fff' },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  link: {
    fontSize: 14,
    fontWeight: '600',
    color: '#145544',
    textDecorationLine: 'underline',
  },
  input: {
    borderWidth: 1,
    borderColor: '#7c928a',
    borderRadius: 8,
    minHeight: 64,
    marginTop: 8,
    padding: 8,
    color: '#1f2937',
  },
  text: { fontSize: 14, color: '#1f2937' },
});
function Action({
  label,
  disabled = false,
  press,
}: {
  label: string;
  disabled?: boolean;
  press: () => void;
}) {
  return (
    <Pressable
      accessibilityRole='button'
      style={[styles.action, disabled && { opacity: 0.5 }]}
      disabled={disabled}
      onPress={press}
    >
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}
export function ReportContent({
  kind,
  subjectId,
}: {
  kind: SafetyKind;
  subjectId: string;
}) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState('');
  const [reason, setReason] = useState<keyof typeof safetyReasons>(
    kind === 'message' ? 'harassment' : 'fake'
  );
  const [busy, setBusy] = useState(false);
  async function report() {
    if (busy) return;
    setBusy(true);
    try {
      await mobileApiClient.post('/api/safety', {
        action: 'report',
        kind,
        subjectId,
        reason,
        details,
      });
      setDetails('');
      setOpen(false);
      Alert.alert('Report received', 'Follow up in Help and support.');
    } catch {
      Alert.alert('Unable to report', 'Please retry or contact support.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={styles.row}>
      <Action
        label={open ? 'Close report' : 'Report ' + kind}
        press={() => setOpen(!open)}
      />
      {open && (
        <>
          <Text style={styles.text}>
            Choose a reason. For immediate danger contact emergency services.
          </Text>
          {Object.entries(safetyReasons).map(([key, label]) => (
            <Pressable
              key={key}
              style={styles.action}
              accessibilityRole='radio'
              accessibilityState={{ checked: reason === key }}
              onPress={() => setReason(key as keyof typeof safetyReasons)}
            >
              <Text style={styles.text}>
                {reason === key ? '● ' : '○ '}
                {label}
              </Text>
            </Pressable>
          ))}
          <TextInput
            multiline
            accessibilityLabel='What happened?'
            placeholder='What happened? At least 5 characters'
            maxLength={1500}
            style={styles.input}
            value={details}
            onChangeText={setDetails}
          />
          <Action
            disabled={busy || details.trim().length < 5}
            label='Send report'
            press={() => void report()}
          />
        </>
      )}
    </View>
  );
}

export function ContactControls({
  jobId,
  peerId,
  blocked,
  change,
  onSupport,
}: {
  jobId: string;
  peerId: string;
  blocked: boolean;
  change: (blocked: boolean) => void;
  onSupport: () => void;
}) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    change(false);
    async function load() {
      try {
        const r = await mobileApiClient.get<{ blocked: boolean }>(
          '/api/safety?peerId=' + encodeURIComponent(peerId)
        );
        if (current) change(r.blocked === true);
      } catch {
        // Sending always requires the independent server-side contact check.
      } finally {
        if (current) setBusy(false);
      }
    }
    setBusy(true);
    void load();
    return () => {
      current = false;
    };
  }, [jobId, peerId, change]);
  async function set() {
    if (busy) return;
    setBusy(true);
    try {
      await mobileApiClient.post('/api/safety', {
        action: 'block',
        jobId,
        peerId,
        blocked: !blocked,
      });
      change(!blocked);
      Alert.alert(
        blocked ? 'Block removed' : 'User blocked',
        blocked
          ? 'Your block has been removed.'
          : 'Direct messages and calls are paused. Job records remain available. Use support to coordinate access and handover.'
      );
    } catch {
      Alert.alert(
        'Unable to update contact preferences',
        'Try again or contact support.'
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <View
      style={[
        styles.row,
        {
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
        },
      ]}
    >
      <Action
        label={blocked ? 'Unblock user' : 'Block user'}
        press={() => void set()}
        disabled={busy}
      />
      <Action
        label={blocked ? 'Coordinate work through support' : 'Support'}
        press={onSupport}
      />
    </View>
  );
}

export function SafetyDecisions() {
  const [items, setItems] = useState<SafetyHistory['reports']>([]);
  const [selected, setSelected] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  async function load() {
    try {
      const data = await mobileApiClient.get<unknown>('/api/safety');
      setItems(safetyHistorySchema.parse(data).reports);
      setOpen(true);
    } catch {
      Alert.alert(
        'Unable to load safety decisions',
        'Use a support request to appeal.'
      );
    }
  }
  async function send() {
    if (busy) return;
    setBusy(true);
    try {
      await mobileApiClient.post('/api/safety', {
        action: 'appeal',
        reportId: selected,
        details,
      });
      setSelected('');
      setDetails('');
      await load();
      Alert.alert(
        'Appeal received',
        'Your case will be reviewed independently.'
      );
    } catch {
      Alert.alert('Unable to appeal', 'Try again or contact support.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={styles.row}>
      <Action
        label={open ? 'Close safety decisions' : 'Safety decisions and appeals'}
        press={() => (open ? setOpen(false) : void load())}
      />
      {open && items.length === 0 && (
        <Text style={styles.text}>No decisions to display.</Text>
      )}
      {open &&
        items.map((item) => (
          <View key={item.id}>
            <Text style={styles.text}>
              {item.kind} · {new Date(item.date).toLocaleDateString('en-GB')} ·{' '}
              {item.decision}
            </Text>
            {item.appeal && (
              <Text style={styles.text}>Appeal {item.appeal}</Text>
            )}
            {item.canAppeal && (
              <Action
                label='Appeal decision'
                press={() => {
                  setSelected(item.id);
                  setDetails('');
                }}
              />
            )}
            {item.canAppeal && item.id === selected && (
              <>
                <TextInput
                  multiline
                  accessibilityLabel='Appeal details'
                  style={styles.input}
                  placeholder='Why should this be reconsidered?'
                  maxLength={1500}
                  value={details}
                  onChangeText={setDetails}
                />
                <Action
                  label='Send appeal'
                  disabled={busy || details.trim().length < 5}
                  press={() => void send()}
                />
              </>
            )}
          </View>
        ))}
    </View>
  );
}
