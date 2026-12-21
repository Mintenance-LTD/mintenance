import React from 'react';
import { View, Text, TextInput } from 'react-native';
import { me } from '../../../../design-system/mint-editorial';
import { styles } from '../theme/styles';

/** Keep prefilled details editable before posting. */
export function IssueDescription({
  title,
  setTitle,
  description,
  setDescription,
}: {
  title: string;
  setTitle: (next: string) => void;
  description: string;
  setDescription: (next: string) => void;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Describe Your Issue</Text>

      <Text style={styles.inputLabel}>What needs fixing?</Text>
      <TextInput
        style={styles.input}
        maxLength={200} value={title}
        onChangeText={setTitle}
        accessibilityLabel='Job title'
        placeholder='e.g. Leaking kitchen tap'
        placeholderTextColor={me.ink3}
      />

      <Text style={styles.inputLabel}>Brief description (optional)</Text>
      <TextInput
        style={[styles.input, styles.textArea]}
        maxLength={4800} value={description}
        onChangeText={setDescription}
        accessibilityLabel='Job description'
        placeholder='Add any helpful details…'
        placeholderTextColor={me.ink3}
        multiline
        numberOfLines={3}
        textAlignVertical='top'
      />
    </View>
  );
}
