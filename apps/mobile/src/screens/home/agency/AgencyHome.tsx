import React, { useEffect, useState } from 'react';
import { AppState, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import type { RootTabParamList } from '../../../navigation/types';
import type { AuthSession } from '../../../contexts/auth-types';
import {
  InboxButton,
  InboxError,
  InboxLoading,
  inboxStyles as styles,
} from '../../properties/components/PortfolioInboxControls';
import { inboxLabel } from '../../properties/components/portfolioInboxModel';
import { AgencySetup } from './AgencySetup';
import { AgencyDashboard } from './AgencyDashboard';
import { agencyIntent, readAgencyHome } from './agencyWorkspace';

type Props = {
  userId: string;
  session: AuthSession;
  children: React.ReactNode;
};

export function AgencyHome({ userId, session, children }: Props) {
  const navigation = useNavigation<NavigationProp<RootTabParamList>>();
  const [personal, setPersonal] = useState(false);
  const [selection, select] = useState<string>();
  const [creating, setCreating] = useState(false);
  const intent = agencyIntent(session, userId);
  const membership = useQuery({
    queryKey: ['agency-home', userId, !!intent],
    queryFn: ({ signal }) => readAgencyHome(!!intent, signal),
    retry: false,
    refetchOnMount: 'always',
    gcTime: 0,
  });
  const { refetch } = membership;
  useEffect(() => {
    // Re-check coverage on return from plan review, invitations or property setup.
    if (creating) return;
    const unsubscribe = navigation.addListener?.('focus', () => void refetch());
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active' && navigation.isFocused?.()) void refetch();
    });
    return () => {
      unsubscribe?.();
      listener.remove();
    };
  }, [navigation, refetch, creating]);

  const data = membership.data;
  const refresh = () => {
    void refetch();
  };
  if (!membership.isError && membership.isFetchedAfterMount && data === null)
    return <>{children}</>;
  if (personal || (membership.isError && !intent)) {
    return (
      <>
        <SafeAreaView edges={['top']}>
          <InboxButton
            label={
              membership.isError ? 'Retry agency access' : 'Agency workspace'
            }
            onPress={() => {
              setPersonal(false);
              refresh();
            }}
          />
        </SafeAreaView>
        {children}
      </>
    );
  }
  const selected = selection
    ? data?.spaces.find((space) => space.id === selection)
    : (data?.spaces.find((space) => space.covered) ?? data?.spaces[0]);
  const review = () =>
    navigation.navigate('ProfileTab', {
      screen: 'Subscription',
      params: { focus: 'agency' },
      initial: false,
    });
  const unavailable =
    membership.isError || (!!selection && !!data && !selected);
  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps='handled'
        refreshControl={
          creating ? undefined : (
            <RefreshControl
              refreshing={membership.isRefetching}
              onRefresh={refresh}
            />
          )
        }
      >
        {unavailable ? (
          <InboxError
            message='We could not confirm your agency workspace.'
            retry={() => {
              select(undefined);
              refresh();
            }}
          />
        ) : !membership.isFetchedAfterMount ||
          !data ||
          membership.isFetching ? (
          <InboxLoading message='Checking workspace access' />
        ) : (
          <>
            <View>
              <Text style={styles.eyebrow}>AGENCY WORKSPACE</Text>
              <Text accessibilityRole='header' style={styles.title}>
                {selected?.name ?? intent?.name}
              </Text>
              <Text style={styles.muted}>
                {selected
                  ? inboxLabel(selected.role)
                  : 'Setting up your agency'}
              </Text>
            </View>
            {data.spaces.length > 1 && (
              <View style={styles.buttons}>
                {data.spaces.map((space) => (
                  <InboxButton
                    key={space.id}
                    label={space.name}
                    selected={space.id === selected?.id}
                    onPress={() => select(space.id)}
                  />
                ))}
              </View>
            )}
            {selected?.covered ? (
              <>
                <AgencyDashboard
                  key={selected.id}
                  userId={userId}
                  workspace={selected}
                  onRefresh={refresh}
                  onInbox={(ticketId) =>
                    navigation.navigate('ProfileTab', {
                      screen: 'PortfolioInbox',
                      params: {
                        orgId: selected.id,
                        ...(ticketId && { ticketId }),
                      },
                      initial: false,
                    })
                  }
                  onCrm={() =>
                    navigation.navigate('ProfileTab', {
                      screen: 'AgencyCrm',
                      params: { orgId: selected.id },
                      initial: false,
                    })
                  }
                />
                {!selected.isBillingOwner && (
                  <Text style={styles.muted}>
                    Your agency covers your access to this workspace.
                  </Text>
                )}
              </>
            ) : selected && !selected.isBillingOwner ? (
              <Text style={styles.muted}>
                This workspace is unavailable. Ask your agency owner to check
                access.
              </Text>
            ) : !selected && intent && data.canCreate ? (
              <AgencySetup
                key={membership.dataUpdatedAt}
                intent={intent}
                properties={data.properties}
                busy={creating}
                onPending={setCreating}
                onCreated={(id) => {
                  select(id);
                  refresh();
                }}
                addProperty={() =>
                  navigation.navigate('ProfileTab', {
                    screen: 'AddProperty',
                    initial: false,
                  })
                }
              />
            ) : (
              <View style={styles.panel}>
                <Text style={styles.heading}>
                  {selected
                    ? 'Check your Agency plan'
                    : 'Set up your workspace'}
                </Text>
                <Text style={styles.muted}>
                  {selected
                    ? 'Your workspace needs active Agency access.'
                    : 'You estimated ' +
                      intent?.size +
                      ' properties. Review the Agency plan, then link your first property.'}{' '}
                  One owner subscription covers the team.
                </Text>
                <InboxButton
                  primary
                  label='Review Agency plan'
                  onPress={review}
                />
              </View>
            )}
            <InboxButton
              label='Refresh access'
              disabled={creating}
              onPress={refresh}
            />
          </>
        )}
        <InboxButton
          label='Personal home'
          disabled={creating}
          onPress={() => setPersonal(true)}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
