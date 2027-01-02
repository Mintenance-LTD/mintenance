import React from 'react';
import { Text, View } from 'react-native';
import { Input } from '../../../components/ui/Input';
import {
  InboxButton,
  inboxStyles as styles,
} from '../../properties/components/PortfolioInboxControls';

type Props = {
  email: string;
  companyName: string;
  propertyCount: string;
  joiningTeam: boolean;
  errors: { companyName?: string; propertyCount?: string };
  onSelectTeam: (joining: boolean) => void;
  onChangeName: (name: string) => void;
  onChangeCount: (count: string) => void;
};

export function AgencyRegistration({
  email,
  companyName,
  propertyCount,
  joiningTeam,
  errors,
  onSelectTeam,
  onChangeName,
  onChangeCount,
}: Props) {
  return (
    <View style={styles.panel}>
      <Text style={styles.eyebrow}>WORK EMAIL</Text>
      <Text style={styles.text}>{email}</Text>
      <View style={styles.buttons}>
        <InboxButton
          label='Set up an agency'
          selected={!joiningTeam}
          onPress={() => onSelectTeam(false)}
        />
        <InboxButton
          label='Join a team'
          selected={joiningTeam}
          onPress={() => onSelectTeam(true)}
        />
      </View>
      {joiningTeam ? (
        <Text style={styles.muted}>
          Confirm your email, then accept the team invitation sent by your
          agency. The workspace owner handles billing.
        </Text>
      ) : (
        <>
          <Text style={styles.text}>Company name</Text>
          <Input
            mint
            testID='agency-company-input'
            label='Company name'
            placeholder='Enter your registered or trading name'
            value={companyName}
            onChangeText={onChangeName}
            autoCapitalize='words'
            autoComplete='organization'
            maxLength={100}
            errorText={errors.companyName}
            required
            fullWidth
          />
          <Text style={styles.text}>Properties managed</Text>
          <Input
            mint
            testID='agency-properties-input'
            label='Properties managed'
            placeholder='Number of properties'
            value={propertyCount}
            onChangeText={onChangeCount}
            keyboardType='number-pad'
            maxLength={7}
            errorText={errors.propertyCount}
            required
            fullWidth
          />
          <Text style={styles.muted}>
            After you verify your email, you can review the Agency plan and link
            your first property. An estimated property count is fine.
          </Text>
        </>
      )}
    </View>
  );
}
