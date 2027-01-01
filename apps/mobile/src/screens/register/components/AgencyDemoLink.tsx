import React from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { me } from '../../../design-system/mint-editorial';

// Keep this public destination independent of all registration fields.
// The staging origin matches the agency QA profiles in eas.json. A missing
// or mismatched preview configuration must never open the live form.
function demoUrl() {
  const path = '/contact?category=agency-demo';
  const environment = process.env.EXPO_PUBLIC_ENVIRONMENT;
  const configured = process.env.EXPO_PUBLIC_WEB_URL?.replace(/\/$/, '');
  if (
    environment === 'production' &&
    (!configured ||
      configured === 'https://www.mintenance.co.uk' ||
      configured === 'https://mintenance.co.uk')
  )
    return 'https://www.mintenance.co.uk' + path;
  if (
    environment === 'staging' &&
    configured === 'https://mintenance-native-qa-mintenance.vercel.app'
  )
    return configured + path;
  return null;
}

export function AgencyDemoLink() {
  const url = demoUrl();
  if (!url) return null;

  const openDemo = async () => {
    try {
      const { openBrowserAsync } = await import('expo-web-browser');
      await openBrowserAsync(url);
    } catch {
      Alert.alert('Could not open the demo page', 'Please try again later.');
    }
  };

  return (
    <TouchableOpacity
      accessibilityRole='link'
      accessibilityHint='Opens the demo request form in your browser'
      onPress={openDemo}
      style={styles.link}
    >
      <Text style={styles.text}>No invitation? Request an agency demo</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  link: {
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  text: {
    color: me.brand,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
    textDecorationLine: 'underline',
  },
});
