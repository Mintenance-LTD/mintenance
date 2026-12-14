import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  Image,
} from 'react-native';
import { randomUUID } from 'expo-crypto';
import { me } from '../../design-system/mint-editorial';
import { mobileApiClient } from '../../utils/mobileApiClient';

type Source = {
  sourceFingerprint: string;
  images: { id: string; url: string | null }[];
};
const choices = {
  visible_defect: 'Visible issue',
  no_visible_defect: 'No visible issue',
  insufficient_evidence: 'More photos needed',
};

export function ReportObservation({ id }: { id: string }) {
  const [source, setSource] = useState<Source>();
  const [selected, select] = useState<string[]>([]);
  const [outcome, choose] = useState<keyof typeof choices>();
  const [notes, write] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, finish] = useState(false);
  const [error, fail] = useState('');
  const retry = useRef<{
    key: string;
    requestId: string;
    occurredOn: string;
  } | null>(null);
  const locked = useRef(false);
  const path = '/api/assessments/' + encodeURIComponent(id) + '/activity';
  const run = async () => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    fail('');
    try {
      if (!source) {
        const data = await mobileApiClient.get<Source>(path);
        if (!data?.sourceFingerprint || !data.images?.some((i) => i.url)) {
          fail('Photos are unavailable. Reopen the saved survey to try again.');
          return;
        }
        setSource(data);
        return;
      }
      if (!selected.length || !outcome || notes.trim().length < 10) {
        fail('Choose a photo, a finding and at least 10 characters of detail.');
        return;
      }
      const fields = {
        kind: 'correction',
        outcome,
        notes: notes.trim(),
        evidenceImageIds: selected,
        sourceFingerprint: source.sourceFingerprint,
      };
      const key = JSON.stringify(fields);
      if (retry.current?.key !== key)
        retry.current = {
          key,
          requestId: randomUUID(),
          occurredOn: new Date().toISOString().slice(0, 10),
        };
      const { requestId, occurredOn } = retry.current;
      await mobileApiClient.post(path, { ...fields, requestId, occurredOn });
      finish(true);
    } catch {
      fail(
        source
          ? 'Unable to confirm your report. Retry or check the saved survey for changes.'
          : 'Unable to load photos. Please try again.'
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  if (done)
    return (
      <Text accessibilityRole='alert' style={s.copy}>
        Correction recorded in survey activity. The original findings remain
        unchanged.
      </Text>
    );
  return (
    <View style={s.box}>
      {source && (
        <>
          <Text style={s.copy}>
            Select the photos your correction applies to.
          </Text>
          <View style={s.row}>
            {source.images.map(
              ({ id, url }, i) =>
                url && (
                  <TouchableOpacity
                    disabled={busy}
                    key={id}
                    accessibilityRole='checkbox'
                    accessibilityState={{ checked: selected.includes(id) }}
                    accessibilityLabel={`Photo ${i + 1}`}
                    onPress={() =>
                      select((old) =>
                        old.includes(id)
                          ? old.filter((v) => v !== id)
                          : [...old, id]
                      )
                    }
                    style={[s.choice, selected.includes(id) && s.active]}
                  >
                    <Image
                      source={{ uri: url }}
                      style={{ width: 70, height: 70, borderRadius: 8 }}
                    />
                    <Text style={s.copy}>
                      {selected.includes(id) ? '✓ ' : ''}Photo {i + 1}
                    </Text>
                  </TouchableOpacity>
                )
            )}
          </View>
          {(Object.keys(choices) as (keyof typeof choices)[]).map((k) => (
            <TouchableOpacity
              key={k}
              disabled={busy}
              accessibilityRole='radio'
              accessibilityState={{ checked: outcome === k }}
              onPress={() => choose(k)}
              style={[s.choice, outcome === k && s.active]}
            >
              <Text style={s.copy}>
                {outcome === k ? '✓ ' : ''}
                {choices[k]}
              </Text>
            </TouchableOpacity>
          ))}
          <TextInput
            accessibilityLabel='Correction details'
            editable={!busy}
            multiline
            maxLength={4000}
            style={[s.choice, s.copy, { minHeight: 88 }]}
            placeholderTextColor={me.ink2}
            placeholder='What did you observe?'
            value={notes}
            onChangeText={write}
          />
        </>
      )}
      {!!error && (
        <Text accessibilityRole='alert' style={s.copy}>
          {error}
        </Text>
      )}
      <TouchableOpacity
        accessibilityRole='button'
        disabled={busy}
        onPress={run}
        style={s.choice}
      >
        <Text style={s.action}>
          {busy
            ? 'Please wait…'
            : source
              ? 'Save correction'
              : 'Report a correction'}
        </Text>
      </TouchableOpacity>
      {source && !busy && (
        <TouchableOpacity
          accessibilityRole='button'
          style={s.choice}
          onPress={() => {
            setSource(undefined);
            select([]);
            fail('');
          }}
        >
          <Text style={s.copy}>Close</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  box: { gap: 8, marginVertical: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  copy: { fontSize: 15, lineHeight: 21, color: me.ink },
  choice: {
    padding: 10,
    borderRadius: 12,
    minHeight: 46,
    borderWidth: 1,
    borderColor: me.line,
    justifyContent: 'center',
  },
  active: { backgroundColor: me.brandSoft, borderColor: me.brand2 },
  action: { fontWeight: '600', color: me.brand2, textAlign: 'center' },
});
