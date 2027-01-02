import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { me } from '../../../design-system/mint-editorial';
import {
  InboxButton,
  InboxError,
  InboxLoading,
  inboxStyles as styles,
} from '../../properties/components/PortfolioInboxControls';
import {
  canManageInbox,
  inboxLabel,
} from '../../properties/components/portfolioInboxModel';
import { readOverview, type AgencySpace } from './agencyWorkspace';
import { AgencyOperations } from './AgencyOperations';

type Props = {
  workspace: AgencySpace;
  userId: string;
  onInbox: (ticketId?: string) => void;
  onCrm: () => void;
  onRefresh: () => void;
};

function dueDate(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return '';
  return (
    ' · Due ' +
    new Date(value).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
    })
  );
}

export function AgencyDashboard({
  workspace,
  userId,
  onInbox,
  onCrm,
  onRefresh,
}: Props) {
  const overview = useQuery({
    queryKey: ['agency-overview', userId, workspace.id, workspace.role],
    queryFn: ({ signal }) => readOverview(workspace.id, signal),
    enabled: workspace.covered && canManageInbox(workspace.role),
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
  });
  if (!workspace.covered || !canManageInbox(workspace.role) || overview.isError)
    return (
      <InboxError
        message='Could not verify access to this workspace. Check access again.'
        retry={onRefresh}
      />
    );
  if (!overview.isFetchedAfterMount || !overview.data)
    return <InboxLoading message='Loading the team’s repairs' />;
  const { open, urgent, overdue, properties, team, latest } = overview.data;
  return (
    <>
      <View style={local.summary}>
        <Text style={local.eyebrow}>MAINTENANCE TODAY</Text>
        <View style={local.metrics}>
          {[
            ['Open', open],
            ['Urgent', urgent],
            ['Overdue', overdue],
          ].map(([label, total]) => (
            <View key={label} style={local.metric} accessible>
              <Text style={local.value}>{total}</Text>
              <Text style={local.caption}>{label}</Text>
            </View>
          ))}
        </View>
        <Text style={local.capacity}>
          {properties} {properties === 1 ? 'property' : 'properties'} · {team}{' '}
          team {team === 1 ? 'member' : 'members'}
        </Text>
      </View>
      <View style={styles.buttons}>
        <InboxButton primary label='Team inbox' onPress={() => onInbox()} />
        {canManageInbox(workspace.role) && (
          <InboxButton label='Landlord CRM' onPress={onCrm} />
        )}
      </View>
      <AgencyOperations
        key={userId + ':' + workspace.id + ':' + workspace.role}
        workspace={workspace}
        userId={userId}
      />
      <View style={styles.panel}>
        <Text accessibilityRole='header' style={styles.heading}>
          Open repairs by due date
        </Text>
        {latest.length === 0 && (
          <Text style={styles.muted}>No open tickets in this workspace.</Text>
        )}
        {latest.map((ticket) => (
          <Pressable
            key={ticket.id}
            accessibilityRole='button'
            style={[styles.item, local.row]}
            onPress={() => onInbox(ticket.id)}
          >
            <View style={styles.itemText}>
              <Text style={styles.text}>{ticket.title}</Text>
              <Text style={styles.muted}>
                {inboxLabel(ticket.status)} · {inboxLabel(ticket.priority)}
                {dueDate(ticket.sla_due_at)}
              </Text>
            </View>
            <Ionicons name='chevron-forward' size={18} color={me.brand} />
          </Pressable>
        ))}
      </View>
    </>
  );
}

const local = StyleSheet.create({
  summary: {
    backgroundColor: me.forest,
    borderRadius: me.radius.card,
    padding: 18,
    gap: 16,
  },
  eyebrow: {
    fontFamily: me.font.bodyBold,
    color: me.mint,
    fontSize: 12,
    letterSpacing: 1.2,
  },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metric: { flexGrow: 1, flexBasis: 72 },
  value: { color: me.onBrand, fontFamily: me.font.display, fontSize: 30 },
  caption: { color: me.onBrand, fontFamily: me.font.body, fontSize: 14 },
  capacity: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: me.mint,
    paddingTop: 12,
    color: me.onBrand,
    fontFamily: me.font.bodySemiBold,
    fontSize: 14,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
});
