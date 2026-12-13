import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { me } from '../../design-system/mint-editorial';

const steps = {
  Onboarding: ['Take a quick tour', 'compass-outline'],
  PushSoftAsk: ['Review job notifications', 'notifications-outline'],
  FirstProperty: ['Add your first property', 'home-outline'],
  LocationSoftAsk: ['Review location access', 'location-outline'],
  ServiceArea: ['Set your service area', 'map-outline'],
  IdentitySetup: ['Verify your identity', 'id-card-outline'],
  BackgroundCheck: ['Review your background check', 'shield-checkmark-outline'],
  SelfieCapture: ['Verify your photo', 'camera-outline'],
  StripeConnect: ['Set up payouts', 'wallet-outline'],
  AlwaysLocation: ['Review trip location settings', 'navigate-outline'],
  HomeownerSetup: ['Tell us about your home', 'home-outline'],
  WelcomeFirstJob: ['Plan your first job', 'clipboard-outline'],
} as const;

type Props = {
  step: keyof typeof steps;
  onOpen: () => void;
  onDismiss: () => void;
};

export function SetupSuggestion({ step, onOpen, onDismiss }: Props) {
  const [title, icon] = steps[step];
  return (
    <View style={styles.card}>
      <TouchableOpacity
        style={styles.open}
        onPress={onOpen}
        accessibilityRole='button'
        accessibilityLabel={title}
      >
        <Ionicons name={icon} size={21} color={me.brand2} />
        <Text style={styles.title}>{title}</Text>
        <Ionicons name='chevron-forward' size={16} color={me.brand2} />
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.dismiss}
        accessibilityRole='button'
        accessibilityLabel={`Dismiss suggestion, ${title}`}
        onPress={onDismiss}
      >
        <Ionicons name='close' size={20} color={me.ink2} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    backgroundColor: me.surface,
    borderWidth: 1,
    borderColor: me.line,
    marginVertical: 6,
  },
  open: {
    flex: 1,
    gap: 10,
    minHeight: 56,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: { flex: 1, color: me.ink, fontSize: 15, fontWeight: '600' },
  dismiss: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
