import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { mobileApiClient } from '../../utils/mobileApiClient';
import {
  canManageInbox,
  type WorkspaceAccess,
} from '../../screens/properties/components/portfolioInboxModel';
import {
  PROPERTY_VIEWS,
  propertyNavigationVisible,
  type PropertyView,
} from '@mintenance/shared';
import { usePropertyView } from '../../hooks/usePropertyView';
import type { RootTabParamList } from '../../navigation/types';
import { me } from '../../design-system/mint-editorial';
import { PropertyChoice } from './PropertyChoice';

export function PropertyViewSwitcher({
  showPropertyManagerQuotes = false,
}: {
  showPropertyManagerQuotes?: boolean;
}) {
  const { view, setView, ready, enabled, saved, accountId } = usePropertyView();
  const navigation = useNavigation<NavigationProp<RootTabParamList>>();
  if (!enabled) return null;
  return (
    <View style={styles.row}>
      <PropertyChoice
        label='Your view'
        value={view}
        options={PROPERTY_VIEWS}
        disabled={!ready}
        onChange={(value) => setView(value as PropertyView)}
      >
        {(dismiss) => (
          <>
            {showPropertyManagerQuotes &&
              ready &&
              propertyNavigationVisible(view, '/agency-work') && (
                <TouchableOpacity
                  accessibilityRole='button'
                  style={styles.linkButton}
                  onPress={() => {
                    dismiss();
                    navigation.navigate('ProfileTab', {
                      screen: 'AgencyPrivateWork',
                      params: { viewer: 'landlord' },
                    });
                  }}
                >
                  <Text style={styles.link}>Property manager quotes</Text>
                </TouchableOpacity>
              )}
            <Text style={styles.detail}>
              Your plan and property permissions still apply.
            </Text>
            <TouchableOpacity
              accessibilityRole='button'
              style={styles.linkButton}
              onPress={() => {
                dismiss();
                navigation.navigate('ProfileTab', { screen: 'Subscription' });
              }}
            >
              <Text style={styles.link}>Plan & features</Text>
            </TouchableOpacity>
            {!saved && (
              <Text style={styles.detail}>
                This view is temporary because device storage is unavailable.
              </Text>
            )}
          </>
        )}
      </PropertyChoice>
      <TouchableOpacity
        accessibilityRole='button'
        style={[styles.linkButton, { marginLeft: 'auto' }]}
        onPress={() =>
          navigation.navigate('ProfileTab', { screen: 'Properties' })
        }
      >
        <Ionicons name='business-outline' size={17} color={me.brand2} />
        <Text style={styles.link}>Property records</Text>
        <Ionicons name='chevron-forward' size={15} color={me.brand2} />
      </TouchableOpacity>
      {ready && view === 'agency' && accountId && (
        <AgencyWorkspaceLinks
          key={accountId}
          accountId={accountId}
          navigation={navigation}
        />
      )}
    </View>
  );
}
function AgencyWorkspaceLinks({
  accountId,
  navigation,
}: {
  accountId: string;
  navigation: NavigationProp<RootTabParamList>;
}) {
  const access = useQuery({
    queryKey: ['property-view-workspace-access', accountId],
    queryFn: ({ signal }) =>
      mobileApiClient.get<WorkspaceAccess>('/api/portfolio/workspace', {
        signal,
      }),
    refetchOnMount: 'always',
    retry: false,
  });
  const data =
    access.isFetchedAfterMount &&
    !access.isError &&
    Array.isArray(access.data?.workspaces)
      ? access.data
      : undefined;
  const hasWorkspace = !!data?.workspaces.length;
  const canSetUp = data?.canSetUp && (data.unlinkedProperties?.length ?? 0) > 0;
  const canOpenCrm = data?.workspaces.some(({ role }) => canManageInbox(role));
  const workspaceLabel = hasWorkspace
    ? 'Open Agency workspace'
    : 'Set up an Agency workspace';
  return (
    <View style={styles.agency}>
      {(hasWorkspace || canSetUp) && (
        <TouchableOpacity
          accessible
          accessibilityLabel={workspaceLabel}
          accessibilityRole='button'
          style={styles.linkButton}
          onPress={() =>
            navigation.navigate('ProfileTab', { screen: 'PortfolioInbox' })
          }
        >
          <Ionicons name='briefcase-outline' size={17} color={me.brand2} />
          <Text style={styles.link}>
            {hasWorkspace ? 'Workspace' : 'Set up an Agency workspace'}
          </Text>
        </TouchableOpacity>
      )}
      {canOpenCrm && (
        <TouchableOpacity
          accessible
          accessibilityLabel='Open Agency CRM'
          accessibilityRole='button'
          style={styles.linkButton}
          onPress={() =>
            navigation.navigate('ProfileTab', { screen: 'AgencyCrm' })
          }
        >
          <Ionicons name='people-outline' size={17} color={me.brand2} />
          <Text style={styles.link}>Agency CRM</Text>
        </TouchableOpacity>
      )}
      {!!data && !canOpenCrm && (
        <Text style={styles.detail}>
          Shared properties and agency workspace access are separate.
        </Text>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  row: {
    marginHorizontal: 16,
    marginVertical: 8,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: me.radius.card,
    backgroundColor: me.surface,
    borderColor: me.line2,
    borderWidth: 1,
  },
  agency: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: me.line,
  },
  detail: { color: me.ink2, fontSize: 13, lineHeight: 19, marginBottom: 6 },
  linkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    justifyContent: 'center',
  },
  link: { fontSize: 13, flexShrink: 1, color: me.brand2, fontWeight: '600' },
});
