import React, { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import {
  InboxButton,
  InboxError,
  InboxLoading,
  inboxStyles as styles,
} from '../../properties/components/PortfolioInboxControls';
import {
  inboxLabel,
  workspaceWebUrl,
} from '../../properties/components/portfolioInboxModel';
import {
  type AgencyReport,
  type ReportSection,
  canReadReport,
  certificateStatus,
  londonDate,
  readReport,
  shiftMonth,
} from './agencyReports';
import type { AgencySpace } from './agencyWorkspace';

type Props = { userId: string; workspace: AgencySpace };
const labels = {
  certificates: 'Certificates',
  spending: 'Spending',
  contractors: 'Contractors',
};
const page = 10;

function WebAction({
  workspace,
  view,
}: {
  workspace: AgencySpace;
  view: 'spending' | 'properties';
}) {
  const [failed, setFailed] = useState(false);
  const url = workspaceWebUrl(
    '/agency?orgId=' + encodeURIComponent(workspace.id) + '&view=' + view
  );
  if (
    !url ||
    !workspace.covered ||
    (view === 'properties'
      ? workspace.role !== 'owner' || !workspace.isBillingOwner
      : !canReadReport(workspace, 'spending'))
  )
    return null;
  return (
    <>
      <InboxButton
        label={
          view === 'properties'
            ? 'Import properties on the website'
            : 'Export a statement on the website'
        }
        onPress={() => {
          setFailed(false);
          void Linking.openURL(url).catch(() => setFailed(true));
        }}
      />
      {failed && <InboxError message='Could not open the agency website.' />}
    </>
  );
}

export function AgencyOperations({ workspace, userId }: Props) {
  const [section, select] = useState<ReportSection>();
  const today = londonDate();
  const current = today.slice(0, 7);
  const [month, setMonth] = useState(current);
  if (!canReadReport(workspace, 'certificates')) return null;
  const period = section === 'certificates' ? current : month;
  return (
    <View style={styles.panel}>
      <Text accessibilityRole='header' style={styles.heading}>
        Agency reports
      </Text>
      <View style={styles.buttons}>
        {(['certificates', 'spending', 'contractors'] as const).map(
          (item) =>
            canReadReport(workspace, item) && (
              <InboxButton
                key={item}
                label={labels[item]}
                selected={section === item}
                onPress={() => select(item === section ? undefined : item)}
              />
            )
        )}
      </View>
      {section && canReadReport(workspace, section) && (
        <>
          {section !== 'certificates' && (
            <>
              <Text style={styles.text} accessibilityLiveRegion='polite'>
                {new Date(month + '-01T12:00:00Z').toLocaleDateString('en-GB', {
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'UTC',
                })}
              </Text>
              <View style={styles.buttons}>
                <InboxButton
                  label='Previous month'
                  disabled={month <= '1900-01'}
                  onPress={() => {
                    if (month > '1900-01') setMonth(shiftMonth(month, -1));
                  }}
                />
                <InboxButton
                  label='Next month'
                  disabled={month >= current}
                  onPress={() => {
                    if (month < current) setMonth(shiftMonth(month, 1));
                  }}
                />
              </View>
            </>
          )}
          <Report
            key={section + period}
            workspace={workspace}
            userId={userId}
            section={section}
            month={period}
            today={today}
          />
        </>
      )}
      <WebAction workspace={workspace} view='properties' />
    </View>
  );
}

function Report({
  userId,
  workspace,
  section,
  month,
  today,
}: Props & { section: ReportSection; month: string; today: string }) {
  const query = useQuery({
    queryKey: [
      'agency-operations',
      userId,
      workspace.id,
      workspace.role,
      section,
      month,
    ],
    queryFn: ({ signal }) => readReport(workspace, section, month, signal),
    enabled: canReadReport(workspace, section),
    gcTime: 0,
    refetchOnMount: 'always',
    retry: false,
  });
  const [limit, show] = useState(page);
  if (query.isError)
    return (
      <InboxError
        message='Could not verify this report for your workspace.'
        retry={() => void query.refetch()}
      />
    );
  if (!query.isFetchedAfterMount || !query.data)
    return <InboxLoading message='Loading report' />;
  const data = query.data;
  if (!data.rows.length)
    return (
      <Text style={styles.muted}>
        {section === 'certificates'
          ? 'No properties to check yet.'
          : section === 'spending'
            ? 'No work order costs changed this month.'
            : 'No private assignments were sent this month.'}
      </Text>
    );
  return (
    <>
      <ReportRows report={data} limit={limit} today={today} />
      {data.rows.length > limit && (
        <InboxButton
          label='Show more records'
          onPress={() => show(limit + page)}
        />
      )}
      {data.section === 'spending' && (
        <>
          <Text style={styles.muted}>
            Choose the month and landlord on the website to download a
            statement.
          </Text>
          <WebAction workspace={workspace} view='spending' />
        </>
      )}
    </>
  );
}

function pounds(pence: number) {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
  }).format(pence / 100);
}

function ReportRows({
  report,
  limit,
  today,
}: {
  report: AgencyReport;
  limit: number;
  today: string;
}) {
  if (report.section === 'certificates') {
    const records = report.rows.map((row) => ({
      ...row,
      timing: certificateStatus(row.expiry, today),
    }));
    const count = (label: string) =>
      records.filter((row) => row.timing === label).length;
    return (
      <>
        <Text style={styles.text}>
          {count('Expired')} expired · {count('Due within 30 days')} due within
          30 days · {count('Check records')} to check
        </Text>
        {records.slice(0, limit).map((r, index) => (
          <View key={r.propertyId + index} style={styles.item}>
            <Text style={styles.text}>
              {r.property}
              {r.room ? ' · ' + r.room : ''}
            </Text>
            <Text style={styles.muted}>
              {r.kind
                ? ['epc', 'eicr'].includes(r.kind)
                  ? r.kind.toUpperCase()
                  : inboxLabel(r.kind)
                : 'No certificate recorded'}
              {r.expiry
                ? ' · ' +
                  new Date(r.expiry).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    timeZone: 'UTC',
                  })
                : ''}
            </Text>
            <Text style={r.timing === 'Expired' ? styles.error : styles.text}>
              {r.timing}
            </Text>
          </View>
        ))}
      </>
    );
  }
  if (report.section === 'spending') {
    const sum = (key: 'invoiced' | 'paid') =>
      pounds(report.rows.reduce((total, row) => total + row[key], 0));
    return (
      <>
        <Text style={styles.text}>
          {sum('invoiced')} invoiced · {sum('paid')} paid
        </Text>
        <Text style={styles.muted}>
          Monthly changes on private work orders include corrections.
        </Text>
        {report.rows.slice(0, limit).map((r, index) => (
          <View key={r.propertyId + index} style={styles.item}>
            <Text style={styles.text}>{r.property}</Text>
            <Text style={styles.muted}>
              {r.landlord || 'No linked landlord'} · {r.repairs}{' '}
              {r.repairs === 1 ? 'work order' : 'work orders'}
            </Text>
            <Text style={styles.text}>
              {pounds(r.invoiced)} invoiced · {pounds(r.paid)} paid
            </Text>
          </View>
        ))}
      </>
    );
  }
  const count = (key: 'sent' | 'accepted' | 'completed') =>
    report.rows.reduce((total, row) => total + row[key], 0);
  return (
    <>
      <Text style={styles.text}>
        {count('sent')} sent · {count('accepted')} accepted ·{' '}
        {count('completed')} completed
      </Text>
      <Text style={styles.muted}>
        Private assignments sent this month. Response time runs from dispatch to
        acceptance.
      </Text>
      {report.rows.slice(0, limit).map((r, index) => (
        <View key={index} style={styles.item}>
          <Text style={styles.text}>{r.name}</Text>
          <Text style={styles.muted}>
            {r.accepted} of {r.sent} accepted · {r.completed} completed
          </Text>
          <Text style={styles.muted}>
            {r.minutes === null
              ? 'No response time recorded'
              : 'Average response ' +
                (r.minutes < 60
                  ? r.minutes + ' min'
                  : Math.floor(r.minutes / 60) + 'h ' + (r.minutes % 60) + 'm')}
          </Text>
        </View>
      ))}
    </>
  );
}
