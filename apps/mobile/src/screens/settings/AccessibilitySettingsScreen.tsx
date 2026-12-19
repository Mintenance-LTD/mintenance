/**
 * AccessibilitySettingsScreen — mobile Silver-mode toggle.
 * R3 #5a of docs/RETENTION_ROADMAP_2026.md.
 *
 * Mirrors /settings/accessibility on web. Keeps the screen minimal;
 * future accessibility toggles layer in here.
 */

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Switch,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSilverMode } from '../../hooks/useSilverMode';
import { me } from '../../design-system/mint-editorial';
import { MintScreenBackBar } from '../../components/shared';

export const AccessibilitySettingsScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { silverMode, toggle, loading, saving, error, retry } = useSilverMode();

  if (loading) {
    return (
      <View style={styles.container}>
        <MintScreenBackBar title='Accessibility' fallbackScreen='ProfileMain' />
        <View style={styles.center}>
          <ActivityIndicator
            accessibilityLabel='Loading accessibility settings'
            color={me.brand}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <MintScreenBackBar title='Accessibility' fallbackScreen='ProfileMain' />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 80 }}>
        {error && (
          <View style={styles.section}>
            <Text accessibilityRole='alert'>{error}</Text>
            <TouchableOpacity accessibilityRole='button' onPress={retry}>
              <Text>Reload saved setting</Text>
            </TouchableOpacity>
          </View>
        )}
        <View style={styles.section}>
          <View style={styles.rowTop}>
            <View style={styles.rowLabelGroup}>
              <Text style={styles.rowTitle}>Silver mode</Text>
              <Text style={styles.rowDesc}>
                Use larger text and controls when posting a job.
              </Text>
            </View>
            <Switch
              accessibilityLabel='Silver mode'
              accessibilityHint='Larger controls for posting a job'
              thumbColor={me.surface}
              disabled={loading || saving || !!error}
              value={silverMode}
              onValueChange={() => {
                void toggle();
              }}
              trackColor={{
                false: me.line,
                true: me.brand,
              }}
            />
          </View>
        </View>
        <View style={styles.section}>
          <Text style={styles.rowTitle}>Text size across the app</Text>
          <Text style={styles.rowDesc}>
            Use your phone’s display settings to change the text size for
            messages, job details and other screens.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: me.bg2,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: {
    backgroundColor: me.surface,
    marginHorizontal: 16,
    marginTop: 16,
    padding: 16,
    borderRadius: 16,
    ...me.shadow.card,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rowLabelGroup: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: me.ink,
    marginBottom: 4,
  },
  rowDesc: {
    fontSize: 13,
    color: me.ink2,
    lineHeight: 18,
  },
});

export default AccessibilitySettingsScreen;
