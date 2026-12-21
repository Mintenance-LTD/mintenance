import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RouteProp } from '@react-navigation/native';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../components/ui/Toast';
import { FinancialManagementService } from '../../services/contractor-business';
import type { Invoice } from '../../services/contractor-business/types';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { formatCurrency } from '../../utils/formatCurrency';
import type { ProfileStackParamList } from '../../navigation/types';
import { me } from '../../design-system/mint-editorial';

interface InvoiceDetailScreenProps {
  navigation: NativeStackNavigationProp<ProfileStackParamList, 'InvoiceDetail'>;
  route: RouteProp<ProfileStackParamList, 'InvoiceDetail'>;
}

const STATUS_COLORS: Record<string, string> = {
  paid: me.brand,
  overdue: me.errFg,
  sent: me.accent,
  draft: me.ink2,
  cancelled: me.ink3,
};

export const InvoiceDetailScreen: React.FC<InvoiceDetailScreenProps> = ({
  navigation,
  route,
}) => {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const toast = useToast();
  const { invoiceId } = route.params;
  const accountId = user?.id;
  const scope = useMemo(() => ({ accountId, invoiceId }), [accountId, invoiceId]);
  const activeScope = useRef<typeof scope | null>(null);
  const toastRef = useRef(toast);
  const pendingAction = useRef<typeof scope | null>(null);

  const [result, setResult] = useState<{
    scope: typeof scope; invoice: Invoice | null; loading: boolean; failed?: boolean;
  }>({ scope, invoice: null, loading: !!accountId });
  // Hide the previous account/invoice immediately, before effects run.
  const invoice = result.scope === scope ? result.invoice : null;
  const loading = result.scope === scope ? result.loading : !!accountId;
  const [refresh, setRefresh] = useState(0);
  const [actionScope, setActionScope] = useState<typeof scope | null>(null);
  const busy = actionScope === scope;

  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  useEffect(() => {
    activeScope.current = scope;
    return () => { activeScope.current = null; };
  }, [scope]);

  useEffect(() => {
    let active = true;
    setResult({ scope, invoice: null, loading: !!accountId });
    if (accountId) {
      void FinancialManagementService.getInvoices(accountId).then(invoices => {
        if (active) setResult({ scope, invoice: invoices.find(inv => inv.id === invoiceId) ?? null, loading: false });
      }).catch(() => {
        if (active) {
          toastRef.current.error('Failed to load invoice');
          setResult({ scope, invoice: null, loading: false, failed: true });
        }
      });
    }
    return () => { active = false; };
  }, [accountId, invoiceId, refresh, scope]);

  const runAction = async (action: () => Promise<unknown>, success: string, failure: string) => {
    if (activeScope.current !== scope || pendingAction.current === scope) return;
    pendingAction.current = scope;
    setActionScope(scope);
    try {
      await action();
      if (activeScope.current !== scope) return;
      toastRef.current.success(success);
      setRefresh(value => value + 1);
    } catch {
      if (activeScope.current === scope) toastRef.current.error(failure);
    } finally {
      if (pendingAction.current === scope) {
        pendingAction.current = null;
        if (activeScope.current === scope) setActionScope(null);
      }
    }
  };

  const handleSendReminder = async () => {
    if (!invoice || !accountId) return;
    // The reminder endpoint sends a new notification even when already sent.
    await runAction(
      () => FinancialManagementService.sendInvoiceReminder(invoice.id),
      'Reminder sent', 'Failed to send reminder'
    );
  };

  const handleMarkPaid = () => {
    if (!invoice || !accountId || busy) return;
    Alert.alert(
      'Mark as Paid',
      `Mark invoice #${invoice.invoice_number} as paid?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark Paid',
          onPress: async () => {
            await runAction(
              () => FinancialManagementService.updateInvoiceStatus(invoice.id, 'paid', accountId),
              'Invoice marked as paid', 'Failed to update invoice'
            );
          },
        },
      ]
    );
  };

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

  if (loading) return <LoadingSpinner message='Loading invoice…' />;

  if (!invoice) {
    return (
      <View style={[styles.container, styles.centered]}>
        <View style={styles.emptyIconWrap}>
          <Ionicons name='document-outline' size={32} color={me.ink3} />
        </View>
        <Text style={styles.emptyText}>
          {result.scope === scope && result.failed ? 'Could not load invoice' : 'Invoice not found'}
        </Text>
        {result.scope === scope && result.failed && (
          <TouchableOpacity accessibilityRole='button' style={{ padding: 14 }} onPress={() => setRefresh(value => value + 1)}>
            <Text style={{ color: me.brand, fontWeight: '700' }}>Try again</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity accessibilityRole='button' style={{ padding: 14 }} onPress={() => navigation.goBack()}>
          <Text style={styles.backLink}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const statusColor = STATUS_COLORS[invoice.status] ?? me.ink2;
  const canSendReminder =
    invoice.status === 'sent' || invoice.status === 'overdue';
  const canMarkPaid =
    invoice.status !== 'paid' && invoice.status !== 'cancelled';

  return (
    <View style={styles.container}>
      <StatusBar barStyle='dark-content' backgroundColor={me.surface} />
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name='arrow-back' size={22} color={me.ink} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          Invoice #{invoice.invoice_number}
        </Text>
        <TouchableOpacity
          style={styles.editButton}
          onPress={() =>
            navigation.navigate('CreateInvoice', { invoiceId: invoice.id })
          }
        >
          <Ionicons name='pencil' size={20} color={me.ink} />
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Status Card */}
        <View style={[styles.statusCard, { borderLeftColor: statusColor }]}>
          <View style={[styles.statusBadge, { backgroundColor: statusColor }]}>
            <Text style={styles.statusText}>
              {invoice.status.toUpperCase()}
            </Text>
          </View>
          <Text style={styles.invoiceTotal}>
            {formatCurrency(invoice.total_amount)}
          </Text>
          <Text style={styles.dueDateText}>
            Due {formatDate(invoice.due_date)}
          </Text>
        </View>

        {/* Client Info */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Bill To</Text>
          <Text style={styles.clientName}>
            {invoice.client_name || 'Client'}
          </Text>
          {invoice.job_id && (
            <Text style={styles.detailText}>Job Ref: {invoice.job_id}</Text>
          )}
        </View>

        {/* Dates */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Dates</Text>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Issue Date</Text>
            <Text style={styles.detailValue}>
              {formatDate(invoice.issue_date)}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Due Date</Text>
            <Text
              style={[
                styles.detailValue,
                invoice.status === 'overdue' && { color: me.errFg },
              ]}
            >
              {formatDate(invoice.due_date)}
            </Text>
          </View>
          {invoice.paid_date && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Paid Date</Text>
              <Text style={[styles.detailValue, { color: me.brand }]}>
                {formatDate(invoice.paid_date)}
              </Text>
            </View>
          )}
        </View>

        {/* Line Items */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Line Items</Text>
          {invoice.line_items.map((item, index) => {
            // 2026-05-23 audit-24 P1: API-created invoices ship
            // `unit_price`, not `rate` (the local editor input still
            // uses `rate`). Mobile detail used to render NaN/blank
            // for every API invoice. Coalesce + recompute amount when
            // the row doesn't carry one so totals match.
            const rate = item.unit_price ?? item.rate ?? 0;
            const amount = item.amount ?? rate * (item.quantity ?? 0);
            return (
              <View key={index} style={styles.lineItem}>
                <View style={styles.lineItemLeft}>
                  <Text style={styles.lineItemDesc}>{item.description}</Text>
                  <Text style={styles.lineItemMeta}>
                    {item.quantity} × {formatCurrency(rate)}
                  </Text>
                </View>
                <Text style={styles.lineItemAmount}>
                  {formatCurrency(amount)}
                </Text>
              </View>
            );
          })}
        </View>

        {/* Totals */}
        <View style={styles.section}>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Subtotal</Text>
            <Text style={styles.totalValue}>
              {formatCurrency(invoice.subtotal)}
            </Text>
          </View>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>VAT</Text>
            <Text style={styles.totalValue}>
              {formatCurrency(invoice.tax_amount)}
            </Text>
          </View>
          <View style={[styles.totalRow, styles.totalRowFinal]}>
            <Text style={styles.grandTotalLabel}>Total</Text>
            <Text style={styles.grandTotalValue}>
              {formatCurrency(invoice.total_amount)}
            </Text>
          </View>
        </View>

        {/* Notes */}
        {invoice.notes ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Notes</Text>
            <Text style={styles.notesText}>{invoice.notes}</Text>
          </View>
        ) : null}

        {/* Actions */}
        <View style={styles.actionsSection}>
          {canSendReminder && (
            <TouchableOpacity
              style={styles.reminderButton}
              onPress={handleSendReminder}
              disabled={busy}
              accessibilityState={{ disabled: busy, busy }}
            >
              <Ionicons name='mail-outline' size={18} color={me.ink2} />
              <Text style={styles.reminderButtonText}>Send Reminder</Text>
            </TouchableOpacity>
          )}
          {canMarkPaid && (
            <TouchableOpacity
              style={styles.paidButton}
              onPress={handleMarkPaid}
              disabled={busy}
              accessibilityState={{ disabled: busy, busy }}
            >
              <Ionicons
                name='checkmark-circle-outline'
                size={18}
                color={me.onBrand}
              />
              <Text style={styles.paidButtonText}>Mark as Paid</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: me.bg2 },
  centered: { justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: me.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: me.line,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: me.bg2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editButton: { padding: 8 },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: me.ink,
  },
  scroll: { flex: 1 },
  statusCard: {
    margin: 16,
    backgroundColor: me.surface,
    borderRadius: 16,
    padding: 20,
    borderLeftWidth: 4,
    alignItems: 'flex-start',
    ...me.shadow.card,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginBottom: 12,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
    color: me.onBrand,
  },
  invoiceTotal: {
    fontSize: 28,
    fontWeight: '700',
    color: me.ink,
  },
  dueDateText: {
    fontSize: 14,
    color: me.ink2,
    marginTop: 4,
  },
  section: {
    backgroundColor: me.surface,
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 16,
    padding: 16,
    ...me.shadow.card,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: me.ink3,
    marginBottom: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  clientName: {
    fontSize: 16,
    fontWeight: '600',
    color: me.ink,
  },
  detailText: { fontSize: 13, color: me.ink2, marginTop: 4 },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  detailLabel: { fontSize: 14, color: me.ink2 },
  detailValue: {
    fontSize: 14,
    color: me.ink,
    fontWeight: '500',
  },
  lineItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: me.line,
  },
  lineItemLeft: { flex: 1, paddingRight: 12 },
  lineItemDesc: {
    fontSize: 14,
    color: me.ink,
    fontWeight: '500',
  },
  lineItemMeta: {
    fontSize: 12,
    color: me.ink2,
    marginTop: 2,
  },
  lineItemAmount: {
    fontSize: 14,
    color: me.ink,
    fontWeight: '600',
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  totalRowFinal: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: me.line,
    marginTop: 8,
    paddingTop: 12,
  },
  totalLabel: { fontSize: 14, color: me.ink2 },
  totalValue: {
    fontSize: 14,
    color: me.ink,
    fontWeight: '500',
  },
  grandTotalLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: me.ink,
  },
  grandTotalValue: {
    fontSize: 18,
    fontWeight: '700',
    color: me.ink,
  },
  notesText: {
    fontSize: 14,
    color: me.ink2,
    lineHeight: 20,
  },
  actionsSection: {
    flexDirection: 'row',
    gap: 12,
    marginHorizontal: 16,
    marginTop: 4,
  },
  reminderButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: me.bg2,
    borderRadius: 28,
    paddingVertical: 14,
    gap: 6,
  },
  reminderButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: me.ink,
  },
  paidButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: me.brand,
    borderRadius: 28,
    paddingVertical: 14,
    gap: 6,
  },
  paidButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: me.onBrand,
  },
  emptyIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: me.bg2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyText: { fontSize: 16, color: me.ink2, marginTop: 16 },
  backLink: {
    fontSize: 14,
    color: me.ink,
    marginTop: 12,
    textDecorationLine: 'underline',
  },
});
