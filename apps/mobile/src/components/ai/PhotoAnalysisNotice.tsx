import React from 'react';
import { Alert, Text, View } from 'react-native';
import { PRIVACY_URL } from '../../config/legal';
import { me } from '../../design-system/mint-editorial';

export function PhotoAnalysisNotice({
  includeDescription = false,
  source = 'photo',
  action = 'Send for analysis',
}: {
  includeDescription?: boolean;
  source?: 'photo' | 'job' | 'property' | 'walkthrough';
  action?: string;
}) {
  const shared =
    source === 'property'
      ? 'the first four saved photos (or fewer) and, for full assessments, your notes and available room, property type and age details'
      : source === 'walkthrough'
        ? 'up to 12 still images from your video and available room, property type and age details'
        : source === 'job'
          ? includeDescription
            ? 'up to four selected photos and the first 1,000 characters of your job description'
            : 'up to four selected photos'
          : 'this photo';
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: 15, lineHeight: 22, color: me.ink }}>
        By choosing {action}, you allow Mintenance to share {shared} with its AI
        providers, including OpenAI. Checks through Vercel AI Gateway use photos
        only to describe what is visible. Processing may take place outside the
        UK.
      </Text>
      <Text style={{ fontSize: 15, lineHeight: 22, color: me.ink }}>
        Remove faces, addresses and documents first. Uploads and reports may
        stay on your account for review, including if a check fails. You can
        continue without AI. For access or deletion, contact
        admin@mintenance.co.uk.
      </Text>
      <Text
        accessibilityRole='link'
        style={{
          color: me.brand2,
          textDecorationLine: 'underline',
          paddingVertical: 10,
        }}
        onPress={async () => {
          try {
            const WebBrowser = await import('expo-web-browser');
            await WebBrowser.openBrowserAsync(PRIVACY_URL + '#photo-analysis');
          } catch {
            Alert.alert(
              'Privacy information',
              'Open ' + PRIVACY_URL + '#photo-analysis in your browser.'
            );
          }
        }}
      >
        Privacy, retention and your rights
      </Text>
    </View>
  );
}
