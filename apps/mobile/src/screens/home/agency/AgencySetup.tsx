import React, { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { mobileApiClient } from '../../../utils/mobileApiClient';
import {
  InboxButton,
  InboxError,
  InboxField,
  inboxStyles as styles,
} from '../../properties/components/PortfolioInboxControls';
import {
  propertyLabel,
  type InboxProperty,
} from '../../properties/components/portfolioInboxModel';
import type { AgencyIntent } from './agencyWorkspace';

interface Props {
  intent: AgencyIntent;
  properties: InboxProperty[];
  busy: boolean;
  onPending: (busy: boolean) => void;
  onCreated: (orgId: string) => void;
  addProperty: () => void;
}

export function AgencySetup({
  intent,
  properties,
  busy,
  onPending,
  onCreated,
  addProperty,
}: Props) {
  const [name, setName] = useState(intent.name);
  const [propertyId, setPropertyId] = useState('');
  const [failed, setFailed] = useState(false);
  const creating = useRef(false);
  const property = properties.find((item) => item.id === propertyId);
  const valid =
    !!property && name.trim().length >= 2 && name.trim().length <= 100;
  const submit = async () => {
    if (creating.current || busy || !valid) return;
    creating.current = true;
    onPending(true);
    try {
      const { orgId } = await mobileApiClient.post<{ orgId: string }>(
        '/api/portfolio/workspace',
        { propertyId, workspace: { action: 'create', name: name.trim() } },
        { retries: 0 }
      );
      if (!orgId) throw new Error('Missing workspace');
      onCreated(orgId);
    } catch {
      // The write may have completed. Re-read membership before allowing a
      // second creation attempt.
      setFailed(true);
    } finally {
      onPending(false);
    }
  };
  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>Link your first property</Text>
      <Text style={styles.muted}>
        Your account includes Agency access. Choose a property you own to start
        the shared workspace. Your team will be able to work on its repairs.
      </Text>
      <InboxField
        label='Workspace name'
        value={name}
        onChange={setName}
        maxLength={100}
        disabled={busy}
      />
      {properties.map((item) => (
        <InboxButton
          key={item.id}
          label={propertyLabel(item)}
          selected={item.id === propertyId}
          disabled={busy}
          onPress={() => setPropertyId(item.id)}
        />
      ))}
      <InboxButton
        label='Add a property'
        onPress={addProperty}
        disabled={busy}
      />
      {failed ? (
        <InboxError message='We could not confirm the workspace. Refresh access before trying again.' />
      ) : (
        <InboxButton
          label={
            busy ? 'Creating workspace…' : 'Create workspace and link property'
          }
          primary
          disabled={!valid || busy}
          onPress={() => void submit()}
        />
      )}
    </View>
  );
}
