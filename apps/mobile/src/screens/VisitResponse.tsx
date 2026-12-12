import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { mobileApiClient } from '../utils/mobileApiClient';
export function VisitResponse({
  id,
  date,
  start,
  end,
  response,
  canRespond,
  past,
  onSaved,
  onRefresh,
}: {
  id: string;
  date: string;
  start: string;
  end?: string;
  response?: string;
  canRespond?: boolean;
  past?: boolean;
  onSaved: () => void;
  onRefresh: () => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const saving = useRef(false);
  async function refresh() {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      const loaded = await onRefresh();
      setError(loaded ? '' : 'Couldn’t refresh this visit. Please try again.');
    } catch {
      setError('Couldn’t refresh this visit. Please try again.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  async function save(value: string) {
    if (saving.current || error || value === response || !canRespond) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await mobileApiClient.post('/api/appointments/respond', {
        id,
        date,
        start,
        end,
        response: value,
      });
      onSaved();
    } catch (cause) {
      setError(
        (cause as { statusCode?: number } | null)?.statusCode === 409
          ? 'This visit changed. Refresh to review the latest time.'
          : 'We couldn’t confirm your response. Refresh to check its status.'
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <View>
      <Text>
        {past ? 'Last homeowner response: ' : 'Homeowner response: '}
        {response === 'confirmed'
          ? 'Confirmed'
          : response === 'change_requested'
            ? 'Requested another time'
            : 'Pending'}
      </Text>
      {!!error && canRespond && (
        <>
          <Text accessibilityRole='alert'>{error}</Text>
          <TouchableOpacity
            accessibilityRole='button'
            disabled={busy}
            onPress={() => void refresh()}
          >
            <Text>{busy ? 'Refreshing…' : 'Refresh visit'}</Text>
          </TouchableOpacity>
        </>
      )}
      {canRespond && !error && (
        <>
          <TouchableOpacity
            accessibilityRole='button'
            disabled={busy || response === 'confirmed'}
            onPress={() => void save('confirmed')}
          >
            <Text>{busy ? 'Saving…' : 'Confirm visit'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole='button'
            disabled={busy || response === 'change_requested'}
            onPress={() => void save('change_requested')}
          >
            <Text>Request another time</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}
