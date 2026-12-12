'use client';

import React, { useEffect, useMemo, useState, useCallback } from 'react';
import Link from 'next/link';

import { motion, AnimatePresence } from 'framer-motion';
import { getCsrfHeaders } from '@/lib/csrf-client';
import { useConfirm } from '@/components/ui/confirm-dialog';
import toast from 'react-hot-toast';
import {
  Plus,
  Download,
  CheckCircle,
  AlertCircle,
  Clock,
  Search,
  PoundSterling,
} from 'lucide-react';

import {
  Invoice,
  InvoiceStatus,
  InvoiceManagementClientProps,
  FILTERS,
  STATUS_CONFIG,
  formatCurrency,
} from './InvoiceManagement/types';
import { StatCard } from './InvoiceManagement/StatCard';
import { InvoiceCard } from './InvoiceManagement/InvoiceCard';
import { InvoiceCardSkeleton } from './InvoiceManagement/InvoiceCardSkeleton';
import { DraftInvoiceForm } from './InvoiceManagement/DraftInvoiceForm';
import { EmptyState } from './InvoiceManagement/EmptyState';

// Editorial-only header — renders only when the Mint Editorial cookie
// theme is active. Stays out of the legacy layout entirely so the
// pre-Mint design is unaffected.
function InvoicesHeader() {
  const [isMintEditorial, setIsMintEditorial] = useState(false);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    setIsMintEditorial(
      document.documentElement.dataset.theme === 'mint-editorial'
    );
  }, []);

  if (!isMintEditorial) return null;

  return (
    <div className='col' style={{ gap: 4, marginBottom: 20 }}>
      <h1 className='t-h1'>Invoices</h1>
      <p className='t-body'>
        Create drafts, send invoices and track outstanding balances.
      </p>
    </div>
  );
}

// Main Component
export function InvoiceManagementClient({
  invoices: initialInvoices,
  stats,
}: InvoiceManagementClientProps) {
  const confirm = useConfirm();
  const [invoices, setInvoices] = useState<Invoice[]>(initialInvoices);
  const [selectedFilter, setSelectedFilter] =
    useState<(typeof FILTERS)[number]['id']>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [draft, setDraft] = useState<Invoice | 'new' | null>(null);
  const [isLoading] = useState(false);

  // 2026-05-13 polish pass: hydration-safe theme detection so the toolbar
  // (search field + Create button) + filter-tab row swap to the canonical
  // .card / .field / .chip pattern under Mint Editorial. Legacy users
  // keep the bg-white/rounded-xl shells.
  const [isMintEditorial, setIsMintEditorial] = useState(false);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    setIsMintEditorial(
      document.documentElement.dataset.theme === 'mint-editorial'
    );
  }, []);

  const updateInvoiceStatus = useCallback(
    async (invoiceId: string, status: string) => {
      const previous = [...invoices];
      setInvoices((prev) =>
        prev.map((inv) =>
          inv.id === invoiceId
            ? { ...inv, status: status as InvoiceStatus }
            : inv
        )
      );
      try {
        const csrfHeaders = await getCsrfHeaders();
        const res = await fetch(`/api/contractor/invoices?id=${invoiceId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...csrfHeaders },
          credentials: 'include',
          body: JSON.stringify({ status }),
        });
        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || 'Failed to update invoice');
        }
        const result = await res.json();
        if (result.emailSent === false) {
          toast.error(
            'Invoice updated, but the email failed. Use Remind to retry.'
          );
          return false;
        }
        return true;
      } catch (error) {
        setInvoices(previous);
        toast.error(
          error instanceof Error ? error.message : 'Failed to update invoice'
        );
        return false;
      }
    },
    [invoices]
  );

  const handleSend = useCallback(
    async (invoiceId: string) => {
      const invoice = invoices.find((row) => row.id === invoiceId);
      if (!invoice?.client_email) {
        toast.error('Add the client email before sending.');
        return;
      }
      if (
        !(await confirm({
          title:
            'Send ' +
            invoice.invoice_number +
            ' to ' +
            invoice.client_email +
            '?',
          confirmText: 'Send invoice',
        }))
      )
        return;
      const ok = await updateInvoiceStatus(invoiceId, 'sent');
      if (ok) toast.success('Invoice sent to client');
    },
    [confirm, invoices, updateInvoiceStatus]
  );

  const handleRemind = useCallback(async (invoiceId: string) => {
    try {
      const csrfHeaders = await getCsrfHeaders();
      const res = await fetch(`/api/contractor/invoices?id=${invoiceId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders },
        credentials: 'include',
        body: JSON.stringify({ reminder: true }),
      });
      if (!res.ok || (await res.json()).emailSent !== true)
        throw new Error('Failed to send reminder');
      toast.success('Payment reminder sent');
    } catch {
      toast.error('Failed to send reminder');
    }
  }, []);

  const handleDelete = useCallback(
    async (invoiceId: string) => {
      const ok = await confirm({
        title: 'Delete this invoice?',
        confirmText: 'Delete',
        destructive: true,
      });
      if (!ok) return;
      const previous = [...invoices];
      setInvoices((prev) => prev.filter((inv) => inv.id !== invoiceId));
      try {
        const csrfHeaders = await getCsrfHeaders();
        const res = await fetch(`/api/contractor/invoices?id=${invoiceId}`, {
          method: 'DELETE',
          headers: { ...csrfHeaders },
          credentials: 'include',
        });
        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || 'Failed to delete invoice');
        }
        toast.success('Invoice deleted');
      } catch (error) {
        setInvoices(previous);
        toast.error(
          error instanceof Error ? error.message : 'Failed to delete invoice'
        );
      }
    },
    [invoices, confirm]
  );

  const handleDownloadPDF = useCallback((invoiceId: string) => {
    window.open(
      `/api/contractor/invoices/${encodeURIComponent(invoiceId)}/pdf`,
      '_blank',
      'noopener,noreferrer'
    );
  }, []);

  const handleExportCSV = useCallback(() => {
    const headers = [
      'Invoice #',
      'Client',
      'Email',
      'Amount',
      'Status',
      'Due Date',
      'Created',
    ];
    const rows = invoices.map((inv) => [
      inv.invoice_number,
      inv.client_name,
      inv.client_email || '',
      inv.total_amount.toFixed(2),
      inv.status,
      inv.due_date,
      inv.created_at,
    ]);
    const csv = [headers, ...rows]
      .map((row) =>
        row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      )
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `invoices-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Invoices exported to CSV');
  }, [invoices]);

  // Calculate enhanced stats
  const enhancedStats = useMemo(() => {
    const totalRevenue = invoices
      .filter((inv) => inv.status === 'paid')
      .reduce((sum, inv) => sum + (inv.total_amount || 0), 0);

    const pendingAmount = invoices
      .filter((inv) => inv.status === 'sent' || inv.status === 'partial')
      .reduce(
        (sum, inv) => sum + (inv.total_amount || 0) - (inv.paid_amount || 0),
        0
      );

    const overdueAmount = invoices
      .filter((inv) => inv.status === 'overdue')
      .reduce((sum, inv) => sum + (inv.total_amount || 0), 0);

    return {
      totalRevenue,
      pendingAmount,
      overdueAmount,
      paidThisMonth: stats.paidThisMonth,
    };
  }, [invoices, stats]);

  // Filter and search invoices
  const filteredInvoices = useMemo(() => {
    let filtered = invoices;

    // Apply status filter
    if (selectedFilter !== 'all') {
      filtered = filtered.filter(
        (invoice) => invoice.status === selectedFilter
      );
    }

    // Apply search
    if (searchQuery.trim()) {
      const query = searchQuery.trim().toLowerCase();
      filtered = filtered.filter(
        (invoice) =>
          invoice.invoice_number.toLowerCase().includes(query) ||
          invoice.client_name.toLowerCase().includes(query) ||
          invoice.client_email?.toLowerCase().includes(query)
      );
    }

    // Sort: overdue first, then by due date
    return [...filtered].sort((a, b) => {
      if (a.status === 'overdue' && b.status !== 'overdue') return -1;
      if (a.status !== 'overdue' && b.status === 'overdue') return 1;
      return new Date(a.due_date).getTime() - new Date(b.due_date).getTime();
    });
  }, [invoices, selectedFilter, searchQuery]);

  if (draft)
    return (
      <div className='mx-auto max-w-3xl'>
        <InvoicesHeader />{' '}
        <DraftInvoiceForm
          initial={draft === 'new' ? undefined : draft}
          onCancel={() => setDraft(null)}
          onSaved={(invoice) => {
            setInvoices((prev) => [
              invoice,
              ...prev.filter((row) => row.id !== invoice.id),
            ]);
            setDraft(null);
            setSelectedFilter('draft');
            setSearchQuery('');
            toast.success('Draft saved. No email sent.');
          }}
        />
      </div>
    );
  return (
    <div className='min-h-screen'>
      <InvoicesHeader />
      {/* Stats Dashboard */}
      <div className='grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5'>
        <StatCard
          title='Revenue from invoices'
          value={formatCurrency(enhancedStats.totalRevenue)}
          icon={PoundSterling}
        />
        <StatCard
          title='Outstanding'
          value={formatCurrency(enhancedStats.pendingAmount)}
          icon={Clock}
        />
        <StatCard
          title='Overdue'
          value={formatCurrency(enhancedStats.overdueAmount)}
          icon={AlertCircle}
        />
        <StatCard
          title='Paid this month'
          value={formatCurrency(enhancedStats.paidThisMonth)}
          icon={CheckCircle}
        />
      </div>
      <p className='mb-6 text-sm'>
        <Link href='/contractor/finance' className='font-semibold underline'>
          View Mintenance job payments
        </Link>
      </p>

      {/* Toolbar */}
      <div
        className={
          isMintEditorial
            ? 'card card-pad'
            : 'bg-white rounded-xl border border-gray-200 shadow-sm p-6 mb-6'
        }
        style={isMintEditorial ? { marginBottom: 20 } : undefined}
      >
        <div className='flex flex-col lg:flex-row gap-4 items-start lg:items-center justify-between'>
          {/* Search */}
          <div className='flex-1 w-full lg:max-w-md'>
            <div className='relative'>
              <Search className='absolute left-4 top-1/2 transform -translate-y-1/2 w-5 h-5 text-gray-400' />
              <input
                type='text'
                aria-label='Search invoices'
                placeholder='Invoice number, name or email'
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={
                  isMintEditorial
                    ? 'field'
                    : 'w-full pl-12 pr-4 py-3 rounded-lg border border-gray-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 transition-all outline-none text-sm'
                }
                style={isMintEditorial ? { paddingLeft: 40 } : undefined}
              />
            </div>
          </div>

          <button
            type='button'
            className='inline-flex items-center justify-center gap-2 rounded-lg bg-teal-800 px-4 py-3 font-semibold text-white hover:bg-teal-900'
            onClick={() => setDraft('new')}
          >
            <Plus size={18} aria-hidden='true' />
            Create invoice
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className='flex flex-wrap gap-3 mb-6 pb-2'>
        {FILTERS.map((filter) => {
          const isActive = filter.id === selectedFilter;
          const count =
            filter.id === 'all'
              ? invoices.length
              : invoices.filter((inv) => inv.status === filter.id).length;

          if (isMintEditorial) {
            return (
              <button
                key={filter.id}
                onClick={() => setSelectedFilter(filter.id)}
                aria-pressed={isActive}
                className={isActive ? 'chip on' : 'chip'}
              >
                {filter.label}
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    padding: '1px 6px',
                    borderRadius: 9999,
                    background: isActive
                      ? 'color-mix(in srgb, var(--me-on-brand) 22%, transparent)'
                      : 'var(--me-bg-2)',
                    color: isActive ? 'var(--me-on-brand)' : 'var(--me-ink-3)',
                    marginLeft: 2,
                  }}
                >
                  {count}
                </span>
              </button>
            );
          }

          return (
            <motion.button
              key={filter.id}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => setSelectedFilter(filter.id)}
              className={`flex items-center gap-2.5 px-5 py-3 rounded-lg font-medium transition-all whitespace-nowrap ${
                isActive
                  ? 'bg-gray-900 text-white shadow-lg'
                  : 'bg-white text-gray-700 hover:bg-gray-50 border border-gray-200'
              }`}
            >
              {filter.label}
              <span
                className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold ${
                  isActive
                    ? 'bg-white/20 text-white'
                    : 'bg-gray-100 text-gray-600'
                }`}
              >
                {count}
              </span>
            </motion.button>
          );
        })}
      </div>

      {/* Invoice List */}
      <AnimatePresence mode='wait'>
        {isLoading ? (
          <div className='space-y-4'>
            {[1, 2, 3].map((i) => (
              <InvoiceCardSkeleton key={i} />
            ))}
          </div>
        ) : filteredInvoices.length === 0 ? (
          <EmptyState
            searching={Boolean(searchQuery.trim())}
            onClear={() => setSearchQuery('')}
            filter={
              selectedFilter === 'all'
                ? 'all'
                : STATUS_CONFIG[selectedFilter]?.label || selectedFilter
            }
          />
        ) : (
          <motion.div layout className='space-y-4'>
            {filteredInvoices.map((invoice) => (
              <InvoiceCard
                key={invoice.id}
                invoice={invoice}
                onSend={handleSend}
                onEdit={() => setDraft(invoice)}
                onRemind={handleRemind}
                onDelete={handleDelete}
                onDownloadPDF={handleDownloadPDF}
              />
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Summary Footer */}
      {filteredInvoices.length > 0 && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className={
            isMintEditorial
              ? 'card card-pad'
              : 'mt-8 bg-white rounded-xl border border-gray-200 p-6'
          }
          style={isMintEditorial ? { marginTop: 24 } : undefined}
        >
          <div className='flex flex-wrap items-center justify-between gap-4'>
            <div className='flex items-center gap-6'>
              <div>
                <p
                  className={
                    isMintEditorial
                      ? 't-meta'
                      : 'text-sm font-medium text-gray-600 mb-1'
                  }
                >
                  Showing
                </p>
                <p
                  className={
                    isMintEditorial
                      ? 't-h3'
                      : 'text-lg font-semibold text-gray-900'
                  }
                >
                  {filteredInvoices.length}{' '}
                  {filteredInvoices.length === 1 ? 'invoice' : 'invoices'}
                </p>
              </div>
              <div
                className={isMintEditorial ? '' : 'h-12 w-px bg-gray-300'}
                style={
                  isMintEditorial
                    ? {
                        height: 36,
                        width: 1,
                        background: 'var(--me-line)',
                      }
                    : undefined
                }
              />
              <div>
                <p
                  className={
                    isMintEditorial
                      ? 't-meta'
                      : 'text-sm font-medium text-gray-600 mb-1'
                  }
                >
                  Total Value
                </p>
                <p
                  className={
                    isMintEditorial
                      ? 't-h3'
                      : 'text-lg font-semibold text-gray-900'
                  }
                >
                  {formatCurrency(
                    filteredInvoices.reduce(
                      (sum, inv) => sum + inv.total_amount,
                      0
                    )
                  )}
                </p>
              </div>
            </div>

            <button
              onClick={handleExportCSV}
              className={
                isMintEditorial
                  ? 'btn-secondary btn-sm'
                  : 'flex items-center gap-2 px-5 py-2.5 rounded-lg border border-gray-300 text-gray-700 font-medium hover:bg-gray-50 transition-all'
              }
            >
              <Download className='w-4 h-4' />
              Export to CSV
            </button>
          </div>
        </motion.div>
      )}
    </div>
  );
}
