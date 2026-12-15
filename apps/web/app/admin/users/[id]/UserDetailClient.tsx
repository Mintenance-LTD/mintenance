'use client';

import { useAdminFetch } from '@/components/admin/AdminVerificationProvider';
import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { theme } from '@/lib/admin-theme';
import { AdminMetricCard } from '@/components/admin/AdminMetricCard';
import { AdminCard } from '@/components/admin/AdminCard';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Spinner } from '@/components/ui/Spinner';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { logger } from '@mintenance/shared';
import type { UserDetail, Tab } from './UserDetailTypes';
import { formatCurrency } from './UserDetailTypes';
import {
  ActivityTab,
  JobsTab,
  PaymentsTab,
  ReviewsTab,
} from './UserDetailTabs';
import { UserDetailHeader } from './UserDetailHeader';

// ── Component ───────────────────────────────────────────────────────

interface UserDetailClientProps {
  userId: string;
}

export function UserDetailClient({ userId }: UserDetailClientProps) {
  const adminFetch = useAdminFetch();
  const [data, setData] = useState<UserDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>('activity');
  const [actionLoading, setActionLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean;
    title: string;
    description: string;
    action: () => Promise<void>;
  }>({ open: false, title: '', description: '', action: async () => {} });

  const fetchUserDetail = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {

      const response = await adminFetch(`/api/admin/users/${userId}/detail`, {
        credentials: 'include',
      }, 15000);

      if (!response.ok) {
        const errorData = await response
          .json()
          .catch(() => ({ error: 'Failed to fetch user details' }));
        const errorMsg =
          typeof errorData.error === 'string'
            ? errorData.error
            : `Failed to fetch user details (${response.status})`;
        throw new Error(errorMsg);
      }
      const result = await response.json();
      setData(result.data);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setErrorMsg('Request timed out. Please try again.');
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to load user details'
        );
      }
      logger.error('Error fetching user detail:', err);
    } finally {
      setLoading(false);
    }
  }, [userId, adminFetch]);

  useEffect(() => {
    fetchUserDetail();
  }, [fetchUserDetail]);

  const performAdminAction = async (
    endpoint: string,
    body: Record<string, unknown>
  ) => {
    setActionLoading(true);
    try {
      const csrfRes = await adminFetch('/api/csrf', {
        method: 'GET',
        credentials: 'include',
      });
      const { token: csrfToken } = csrfRes.ok
        ? await csrfRes.json()
        : { token: '' };

      const response = await adminFetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken,
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const errorData = await response
          .json()
          .catch(() => ({ error: 'Action failed' }));
        throw new Error(errorData.error || 'Action failed');
      }

      await fetchUserDetail();
      setConfirmDialog({ ...confirmDialog, open: false });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setActionLoading(false);
    }
  };

  const handleVerify = () => {
    setConfirmDialog({
      open: true,
      title: 'Verify User',
      description:
        'Are you sure you want to verify this user? This will grant them verified status on the platform.',
      action: () =>
        performAdminAction(`/api/admin/users/${userId}/verify`, {
          action: 'approve',
        }),
    });
  };

  const handleUnverify = () => {
    setConfirmDialog({
      open: true,
      title: 'Remove Verification',
      description:
        'Are you sure you want to remove verification from this user?',
      action: () =>
        performAdminAction(`/api/admin/users/${userId}/verify`, {
          action: 'reject',
          reason: 'Verification revoked by admin',
        }),
    });
  };

  // ── Loading State ─────────────────────────────────────────────────
  if (loading) {
    return (
      <div
        style={{
          padding: theme.spacing[8],
          maxWidth: '1440px',
          margin: '0 auto',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            padding: theme.spacing[16],
          }}
        >
          <Spinner size='lg' />
        </div>
      </div>
    );
  }

  // ── Error State ───────────────────────────────────────────────────
  if (errorMsg || !data) {
    return (
      <div
        style={{
          padding: theme.spacing[8],
          maxWidth: '1440px',
          margin: '0 auto',
        }}
      >
        <AdminCard padding='lg'>
          <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: theme.spacing[8] }}>
            <Icon name='alert' size={48} color='#EF4444' />
            <h3
              style={{
                fontSize: '18px',
                fontWeight: 600,
                color: '#0F172A',
                marginTop: 16,
              }}
            >
              {errorMsg || 'User not found'}
            </h3>
            <div
              style={{
                marginTop: 16,
                display: 'flex',
                gap: theme.spacing[3],
                justifyContent: 'center',
              }}
            >
              <Button onClick={fetchUserDetail}>Try Again</Button>
              <Link href='/admin/users'>
                <Button variant='secondary'>Back to Users</Button>
              </Link>
            </div>
          </div>
        </AdminCard>
      </div>
    );
  }

  const { profile, stats } = data;
  const displayName =
    `${profile.firstName || ''} ${profile.lastName || ''}`.trim() ||
    profile.companyName ||
    profile.email.split('@')[0];

  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: 'activity', label: 'Activity', count: data.activity.length },
    {
      value: 'jobs',
      label: 'Jobs',
      count: data.recentJobs.length + data.contractorJobs.length,
    },
    { value: 'payments', label: 'Payments', count: data.paymentHistory.length },
    {
      value: 'reviews',
      label: 'Reviews',
      count: data.reviewsReceived.length + data.reviewsGiven.length,
    },
  ];

  return (
    <div
      style={{
        padding: theme.spacing[8],
        maxWidth: '1440px',
        margin: '0 auto',
        width: '100%',
      }}
    >
      {/* Breadcrumb */}
      <div
        style={{
          marginBottom: theme.spacing[4],
          display: 'flex',
          alignItems: 'center',
          gap: theme.spacing[2],
        }}
      >
        <Link
          href='/admin/users'
          style={{ color: '#475569', fontSize: '14px', textDecoration: 'none' }}
        >
          Users
        </Link>
        <span style={{ color: '#CBD5E1' }}>/</span>
        <span style={{ color: '#0F172A', fontSize: '14px', fontWeight: 500 }}>
          {displayName}
        </span>
      </div>

      {/* User Header Card */}
      <UserDetailHeader
        data={data}
        actionLoading={actionLoading}
        onVerify={handleVerify}
        onUnverify={handleUnverify}
      />

      {/* Quick Stats */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: theme.spacing[4],
          marginBottom: theme.spacing[6],
        }}
      >
        <AdminMetricCard
          label={profile.role === 'contractor' ? 'Jobs Done' : 'Jobs Posted'}
          value={
            profile.role === 'contractor'
              ? stats.jobsCompleted
              : stats.jobsPosted
          }
          icon='briefcase'
          iconColor={theme.colors.adminPrimary}
        />
        <AdminMetricCard
          label='Completed'
          value={stats.jobsCompleted}
          icon='checkCircle'
          iconColor={theme.colors.success}
        />
        {profile.role === 'contractor' && (
          <>
            <AdminMetricCard
              label='Bids Won'
              value={`${stats.bidsWon}/${stats.bidsSent}`}
              icon='target'
              iconColor='#8B5CF6'
            />
            <AdminMetricCard
              label='Avg Rating'
              value={stats.avgRating > 0 ? `${stats.avgRating}/5` : 'N/A'}
              icon='star'
              iconColor='#F59E0B'
              subtitle={`${stats.reviewCount} reviews`}
            />
          </>
        )}
        <AdminMetricCard
          label='Total Spent'
          value={formatCurrency(stats.totalSpent)}
          icon='currencyPound'
          iconColor='#EF4444'
        />
        <AdminMetricCard
          label='Total Earned'
          value={formatCurrency(stats.totalEarned)}
          icon='currencyPound'
          iconColor={theme.colors.success}
        />
      </div>

      {/* Tabs */}
      <AdminCard padding='none' className='overflow-hidden'>
        <div
          role='tablist'
          aria-label='User records'
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            borderBottom: '2px solid #E2E8F0',
            backgroundColor: '#F8FAFC',
          }}
        >
          {tabs.map((tab, index) => (
            <button
              key={tab.value}
              type='button'
              id={`record-tab-${tab.value}`}
              aria-controls={`record-panel-${tab.value}`}
              tabIndex={tab.value === activeTab ? 0 : -1}
              onKeyDown={(event) => {
                let next: number;
                switch (event.key) {
                  case 'ArrowRight':
                    next = (index + 1) % tabs.length;
                    break;
                  case 'ArrowLeft':
                    next = (index + tabs.length - 1) % tabs.length;
                    break;
                  case 'Home':
                    next = 0;
                    break;
                  case 'End':
                    next = tabs.length - 1;
                    break;
                  default:
                    return;
                }
                event.preventDefault();
                setActiveTab(tabs[next].value);
                document.getElementById(`record-tab-${tabs[next].value}`)?.focus();
              }}
              onClick={() => setActiveTab(tab.value)}
              style={{
                padding: `${theme.spacing[4]} ${theme.spacing[5]}`,
                border: 'none',
                borderBottom:
                  activeTab === tab.value
                    ? `2px solid ${theme.colors.adminPrimary}`
                    : '2px solid transparent',
                backgroundColor: 'transparent',
                color: activeTab === tab.value ? '#0F172A' : '#475569',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'all 0.2s',
                marginBottom: '-2px',
                display: 'flex',
                alignItems: 'center',
                gap: theme.spacing[2],
              }}
              aria-selected={activeTab === tab.value}
              role='tab'
            >
              {tab.label}
              {tab.count !== undefined && tab.count > 0 && (
                <span
                  style={{
                    padding: '1px 8px',
                    borderRadius: '10px',
                    fontSize: '11px',
                    fontWeight: 600,
                    backgroundColor:
                      activeTab === tab.value ? '#EFF6FF' : '#F1F5F9',
                    color:
                      activeTab === tab.value
                        ? theme.colors.adminPrimary
                        : '#475569',
                  }}
                >
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {tabs.map(({ value }) => (
          <div
            key={value}
            id={`record-panel-${value}`}
            role='tabpanel'
            aria-labelledby={`record-tab-${value}`}
            hidden={activeTab !== value}
            tabIndex={0}
            style={{ padding: theme.spacing[5] }}
          >
            {activeTab === value && (
              <>
                {value === 'activity' && <ActivityTab data={data} />}
                {value === 'jobs' && <JobsTab data={data} />}
                {value === 'payments' && <PaymentsTab data={data} />}
                {value === 'reviews' && <ReviewsTab data={data} />}
              </>
            )}
          </div>
        ))}
      </AdminCard>

      {/* Confirm Dialog */}
      <AlertDialog
        open={confirmDialog.open}
        onOpenChange={(open) => setConfirmDialog({ ...confirmDialog, open })}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmDialog.title}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDialog.description}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button onClick={confirmDialog.action} disabled={actionLoading}>
              {actionLoading ? <Spinner size='sm' /> : 'Confirm'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
