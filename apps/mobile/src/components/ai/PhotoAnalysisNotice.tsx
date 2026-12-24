import React from 'react';
import { Text, View } from 'react-native';
import { PRIVACY_URL } from '../../config/legal';
import { me } from '../../design-system/mint-editorial';

export function PhotoAnalysisNotice({
  includeDescription = false,
}: {
  includeDescription?: boolean;
}) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: 15, lineHeight: 22, color: me.ink }}>
        By choosing Send for analysis, you allow Mintenance to share{' '}
        {includeDescription
          ? 'your selected photos and job description'
          : 'this photo'}{' '}
        with its AI providers, including OpenAI, for a visual check. Processing
        may take place outside the UK.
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
          const WebBrowser = await import('expo-web-browser');
          await WebBrowser.openBrowserAsync(PRIVACY_URL + '#photo-analysis');
        }}
      >
        Privacy, retention and your rights
      </Text>
    </View>
  );
}
