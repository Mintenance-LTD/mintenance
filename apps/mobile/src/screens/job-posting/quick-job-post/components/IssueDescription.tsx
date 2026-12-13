import React from 'react';
import { View, Text, TextInput } from 'react-native';
import { me } from '../../../../design-system/mint-editorial';
import { styles } from '../theme/styles';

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
      <Text style={styles.sectionTitle}>Job details</Text>
      <Text style={styles.inputLabel}>What needs fixing?</Text>
      <TextInput
        style={styles.input}
        accessibilityLabel='Job title'
        maxLength={200}
        value={title}
        onChangeText={setTitle}
        placeholder='e.g., Leaking kitchen tap'
        placeholderTextColor={me.ink2}
      />
      <Text style={styles.inputLabel}>Brief description (optional)</Text>
      <TextInput
        style={[styles.input, styles.textArea]}
        accessibilityLabel='Job description'
        maxLength={4800}
        value={description}
        onChangeText={setDescription}
        placeholder='Where is the issue and when did it start?'
        placeholderTextColor={me.ink2}
        multiline
        numberOfLines={3}
        textAlignVertical='top'
      />
    </View>
  );
}
