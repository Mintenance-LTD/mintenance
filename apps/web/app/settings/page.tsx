'use client';

import { SessionRetry } from '@/components/auth/SessionRetry';
import React from 'react';
import { AccountBackLink } from '@/components/account/AccountBackLink';
import { AssistanceOptions } from '@/components/account/AssistanceOptions';
import { HomeownerPageWrapper } from '@/app/dashboard/components/HomeownerPageWrapper';
import { useSettingsState } from './_components/use-settings-state';
import { SettingsSidebar } from './_components/settings-sidebar';
import { ProfileSection } from './_components/profile-section';
import { AccountSecuritySection } from './_components/account-security-section';
import { NotificationsSection } from './_components/notifications-section';
import { AppearanceSection } from './_components/appearance-section';
import { PhoneVerificationDialog } from './_components/phone-verification-dialog';

export default function SettingsPage2025({
  params: _params,
  searchParams: _searchParams,
}: {
  params?: Promise<Record<string, string | string[]>>;
  searchParams?: Promise<Record<string, string | string[]>>;
}) {
  // Note: params and searchParams are Promises in Next.js 16, but we use hooks instead
  // Accepting them here prevents React DevTools serialization errors
  const settings = useSettingsState();
  const {
    user,
    sessionError,
    retrySession,
    loadingUser,
    activeSection,
    setActiveSection,
  } = settings;

  if (!loadingUser && !user && sessionError)
    return <SessionRetry retry={retrySession} />;
  if (loadingUser) {
    return (
      <div
        data-theme='mint-editorial'
        className='me-root'
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '60vh',
        }}
      >
        <div style={{ textAlign: 'center' }}>
          <div
            className='animate-spin'
            style={{
              width: 48,
              height: 48,
              borderRadius: 9999,
              border: '4px solid var(--me-brand-soft)',
              borderTopColor: 'var(--me-brand)',
              margin: '0 auto 14px',
            }}
          />
          <p style={{ color: 'var(--me-ink-3)', fontSize: 14 }}>
            Loading settings…
          </p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  const userInitial =
    user.first_name?.[0]?.toUpperCase() || user.email[0].toUpperCase();

  return (
    <HomeownerPageWrapper>
      <div
        data-theme='mint-editorial'
        className='me-root settings-page mx-auto max-w-6xl'
        style={{ minHeight: 0 }}
      >
        <AccountBackLink href='/dashboard' />
        <div className='settings-shell grid items-start gap-6 lg:grid-cols-[222px_minmax(0,1fr)] lg:gap-8'>
          <SettingsSidebar
            activeSection={activeSection}
            onSectionChange={setActiveSection}
          />

          <div className='min-w-0'>
            {activeSection === 'profile' && (
              <ProfileSection
                userInitial={userInitial}
                profileData={settings.profileData}
                setProfileData={settings.setProfileData}
                isSaving={settings.isSaving}
                onSave={settings.handleSaveProfile}
                onReset={settings.handleResetProfile}
                onAvatarUpload={settings.handleAvatarUpload}
              />
            )}

            {activeSection === 'account' && (
              <AccountSecuritySection
                user={{
                  email: user.email,
                  phone: user.phone,
                  email_verified: user.email_verified,
                  phone_verified: user.phone_verified,
                }}
                passwordData={settings.passwordData}
                setPasswordData={settings.setPasswordData}
                twoFactorEnabled={settings.twoFactorEnabled}
                setTwoFactorEnabled={settings.setTwoFactorEnabled}
                showDeleteConfirm={settings.showDeleteConfirm}
                setShowDeleteConfirm={settings.setShowDeleteConfirm}
                isSaving={settings.isSaving}
                csrfToken={settings.csrfToken}
                onChangePassword={settings.handleChangePassword}
                onDeleteAccount={settings.handleDeleteAccount}
                onSendVerificationCode={settings.handleSendVerificationCode}
                onAddPhoneNumber={settings.handleAddPhoneNumber}
                onUpdatePhoneNumber={settings.handleUpdatePhoneNumber}
              />
            )}

            {activeSection === 'notifications' && <NotificationsSection />}

            {activeSection === 'automation' && <AssistanceOptions />}

            {activeSection === 'payments' && (
              <div>
                <h1 className='t-h1' style={{ marginBottom: 4 }}>
                  Payments
                </h1>
                <p className='t-body' style={{ margin: '0 0 20px' }}>
                  Manage your payment methods
                </p>
                <div className='card' style={{ padding: 28 }}>
                  <h2 className='t-h3' style={{ marginBottom: 18 }}>
                    Payment methods
                  </h2>
                  {settings.loadingPayments ? (
                    <p
                      style={{
                        color: 'var(--me-ink-3)',
                        fontSize: 14,
                        padding: '8px 0',
                      }}
                    >
                      Loading payment methods…
                    </p>
                  ) : settings.paymentError ? (
                    <p role='alert'>
                      We couldn't load your cards.{' '}
                      <a href='/settings/payment-methods'>
                        Try again in Payment methods
                      </a>
                      .
                    </p>
                  ) : settings.paymentMethods.length === 0 ? (
                    <p
                      style={{
                        color: 'var(--me-ink-3)',
                        fontSize: 14,
                        padding: '8px 0',
                      }}
                    >
                      No payment methods on file. Add one to get started.
                    </p>
                  ) : (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 12,
                        marginBottom: 20,
                      }}
                    >
                      {settings.paymentMethods.map((pm) => (
                        <div
                          key={pm.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 14,
                            padding: 14,
                            border: '1px solid var(--me-line)',
                            borderRadius: 'var(--me-radius-input)',
                          }}
                        >
                          <input
                            type='radio'
                            name='payment'
                            defaultChecked={pm.isDefault}
                            readOnly
                            style={{ accentColor: 'var(--me-brand)' }}
                          />
                          <div style={{ flex: 1 }}>
                            <p
                              style={{
                                margin: 0,
                                fontWeight: 600,
                                fontSize: 14,
                                color: 'var(--me-ink)',
                                textTransform: 'capitalize',
                              }}
                            >
                              {pm.brand} ending in {pm.last4}
                            </p>
                            <p
                              style={{
                                margin: '2px 0 0',
                                fontSize: 13,
                                color: 'var(--me-ink-3)',
                              }}
                            >
                              Expires {String(pm.expMonth).padStart(2, '0')}/
                              {pm.expYear}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <a
                    href='/settings/payment-methods'
                    className='btn btn-secondary'
                  >
                    Manage payment methods
                  </a>
                </div>
              </div>
            )}

            {activeSection === 'appearance' && <AppearanceSection />}

            {activeSection === 'privacy' && (
              <div>
                <h1 className='t-h1' style={{ marginBottom: 4 }}>
                  Privacy
                </h1>
                <p className='t-body' style={{ margin: '0 0 20px' }}>
                  Manage your privacy and data
                </p>

                {/* Privacy Controls */}
                <div className='card' style={{ padding: 28, marginBottom: 20 }}>
                  <h2 className='t-h3' style={{ marginBottom: 8 }}>
                    Privacy controls
                  </h2>

                  <p className='t-body'>
                    Your profile may be visible to other marketplace users.
                    Account-level profile hiding and optional activity-sharing
                    controls are not currently available. Read our{' '}
                    <a href='/privacy'>Privacy Policy</a> for how your
                    information is used.
                  </p>
                </div>

                {/* Data Export */}
                <div className='card' style={{ padding: 28 }}>
                  <h2 className='t-h3' style={{ marginBottom: 8 }}>
                    Download your data
                  </h2>
                  <p
                    style={{
                      margin: '0 0 16px',
                      fontSize: 13,
                      color: 'var(--me-ink-2)',
                    }}
                  >
                    Download selected account, marketplace and payment records,
                    assessment dates and status, privacy requests and
                    preferences. For files, complete assessments or other
                    personal information, request assisted access at{' '}
                    <a
                      href='mailto:admin@mintenance.co.uk'
                      className='underline'
                    >
                      admin@mintenance.co.uk
                    </a>
                    .
                  </p>
                  <button
                    onClick={settings.handleExportData}
                    disabled={settings.isExporting}
                    className='btn btn-primary'
                    style={{ opacity: settings.isExporting ? 0.6 : 1 }}
                  >
                    {settings.isExporting ? 'Exporting…' : 'Export my data'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <PhoneVerificationDialog
          isOpen={settings.showVerificationDialog}
          verificationCode={settings.verificationCode}
          setVerificationCode={settings.setVerificationCode}
          verificationPhoneNumber={settings.verificationPhoneNumber}
          isSaving={settings.isSaving}
          onVerify={settings.handleVerifyCode}
          onCancel={settings.handleCancelVerification}
          onResend={settings.handleResendCode}
        />
      </div>
    </HomeownerPageWrapper>
  );
}
