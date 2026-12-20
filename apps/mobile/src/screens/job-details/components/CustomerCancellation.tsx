import { Ionicons } from '@expo/vector-icons';
import { me } from '../../../design-system/mint-editorial';
import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  Share,
  StyleSheet,
  Alert,
} from 'react-native';
import * as Crypto from 'expo-crypto';
import { mobileApiClient } from '../../../utils/mobileApiClient';
export function CustomerCancellation({ contractId }: { contractId: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [requestId] = useState(() => Crypto.randomUUID());
  async function cancel() {
    setBusy(true);
    try {
      const d = await mobileApiClient.post<{ message: string }>(
        `/api/contracts/${contractId}/cancellation`,
        { message, requestId }
      );
      setResult(d.message);
      setSent(true);
      setMessage('');
    } catch (e) {
      setResult(
        e instanceof Error
          ? e.message
          : 'Could not save notice. You can notify the contractor and copy admin@mintenance.co.uk.'
      );
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    try {
      const data = await mobileApiClient.get<Record<string, unknown>>(
        `/api/contracts/${contractId}/consent`
      );
      await Share.share({ message: JSON.stringify(data, null, 2) });
    } catch {
      setResult('Could not load agreement records.');
    }
  }
  const disabled = sent || busy || !message.trim();
  return (
    <View style={s.card}>
      <Text style={s.title} accessibilityRole='header'>
        Cancellation and your records
      </Text>
      <Pressable
        accessibilityRole='button'
        style={s.link}
        onPress={() => void copy()}
      >
        <Ionicons name='download-outline' size={20} color={me.brand} />
        <Text style={s.linkText}>Save agreement and recorded choices</Text>
      </Pressable>
      <Text style={s.body}>
        You may notify the contractor and copy admin@mintenance.co.uk, or send a
        clear notice here. A notice does not itself confirm a refund.
      </Text>
      {!sent && (
        <Pressable
          accessibilityRole='button'
          accessibilityState={{ expanded: open }}
          style={s.link}
          onPress={() => setOpen(!open)}
        >
          <Text style={s.linkText}>
            {open ? 'Hide notice' : 'Write a cancellation notice'}
          </Text>
          <Ionicons
            name={open ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={me.brand2}
          />
        </Pressable>
      )}
      {open && !sent && (
        <>
          <TextInput
            accessibilityLabel='Cancellation notice'
            multiline
            value={message}
            onChangeText={setMessage}
            editable={!busy}
            maxLength={5000}
            style={s.input}
            placeholder='Write your notice here'
            placeholderTextColor={me.ink3}
            textAlignVertical='top'
          />
          <Pressable
            accessibilityRole='button'
            accessibilityState={{ disabled }}
            disabled={disabled}
            style={[s.submit, disabled && { backgroundColor: me.bg2 }]}
            onPress={() => {
              if (disabled) return;
              Alert.alert(
                'Send cancellation notice?',
                'This sends your notice to the contractor. It does not confirm a refund.',
                [
                  { text: 'Keep editing', style: 'cancel' },
                  {
                    text: 'Send notice',
                    style: 'destructive',
                    onPress: () => void cancel(),
                  },
                ]
              );
            }}
          >
            <Text
              style={{
                fontWeight: '600',
                color: disabled ? me.ink2 : me.surface,
              }}
            >
              {busy ? 'Sending…' : 'Send cancellation notice'}
            </Text>
          </Pressable>
        </>
      )}
      {!!result && (
        <Text style={s.body} accessibilityLiveRegion='polite'>
          {result}
        </Text>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  card: {
    padding: 16,
    backgroundColor: me.surface,
    borderRadius: me.radius.card,
    marginVertical: 14,
    gap: 8,
  },
  title: { fontSize: 17, fontWeight: '600', color: me.ink },
  link: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 8 },
  linkText: {
    flexShrink: 1,
    fontSize: 15,
    color: me.brand2,
    fontWeight: '600',
  },
  body: { fontSize: 14, lineHeight: 21, color: me.ink2 },
  input: {
    minHeight: 104,
    borderWidth: 1,
    borderColor: me.line,
    borderRadius: 12,
    fontSize: 15,
    color: me.ink,
    padding: 12,
  },
  submit: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: me.errFg,
  },
});
