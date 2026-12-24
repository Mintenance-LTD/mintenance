import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useCSRF } from '@/lib/hooks/useCSRF';
import toast from 'react-hot-toast';
import type {
  SectionKey,
  ProfileData,
  PasswordData,
  UserWithLocation,
} from './types';
import {
  saveProfile,
  uploadAvatar,
  changePassword,
  exportUserData,
  deleteAccount,
  sendVerificationCode,
  verifyPhoneCode,
  resendVerificationCode,
  togglePrivacySetting,
  fetchPaymentMethods,
  fetchPrivacySettings,
  type PaymentMethod,
} from './settings-api';

const SECTION_KEYS: SectionKey[] = [
  'profile',
  'account',
  'notifications',
  'payments',
  'automation',
  'privacy',
  'appearance',
];

function parseSection(raw: string | null): SectionKey {
  if (raw && SECTION_KEYS.includes(raw as SectionKey)) {
    return raw as SectionKey;
  }
  return 'profile';
}

export function useSettingsState() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    user,
    loading: loadingUser,
    error: sessionError,
    refresh,
  } = useCurrentUser();
  const { csrfToken } = useCSRF();

  const tab = searchParams?.get('tab');
  const activeSection = parseSection(
    searchParams?.get('section') ??
      (tab === 'verification' ? 'account' : (tab ?? null))
  );
  const setActiveSection = (section: SectionKey) => {
    if (activeSection === section) return;
    const params = new URLSearchParams(window.location.search);
    params.delete('tab');
    params.set('section', section);
    window.history.pushState(null, '', '/settings?' + params.toString());
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  const [isExporting, setIsExporting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
  const [showVerificationDialog, setShowVerificationDialog] = useState(false);
  const [verificationPhoneNumber, setVerificationPhoneNumber] = useState('');
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);

  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);

  const [privacySettings, setPrivacySettings] = useState<{
    profileVisible: boolean;
    shareActivityData: boolean;
  }>({ profileVisible: true, shareActivityData: false });

  const [profileData, setProfileData] = useState<ProfileData>({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    bio: '',
    profile_image_url: '',
    address: '',
    city: '',
    postcode: '',
  });

  const [passwordData, setPasswordData] = useState<PasswordData>({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  const [original, setOriginal] = useState(profileData);
  const [paymentError, setPaymentError] = useState(false);
  // Load user data into form
  useEffect(() => {
    if (user) {
      const userLoc = user as typeof user & UserWithLocation;
      const loaded = {
        first_name: user.first_name || '',
        last_name: user.last_name || '',
        email: user.email || '',
        phone: user.phone || '',
        bio: user.bio || '',
        profile_image_url: user.profile_image_url || '',
        address: userLoc.address || '',
        city: userLoc.city || '',
        postcode: userLoc.postcode || '',
      };
      setOriginal(loaded);
      setProfileData(loaded);
    }
  }, [user]);

  // Fetch payment methods when user is available
  useEffect(() => {
    setPaymentMethods([]);
    setPaymentError(false);
    if (!user) return;
    let active = true;
    setLoadingPayments(true);
    fetchPaymentMethods()
      .then((cards) => {
        if (active) setPaymentMethods(cards);
      })
      .catch(() => {
        if (active) setPaymentError(true);
      })
      .finally(() => {
        if (active) setLoadingPayments(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!loadingUser && !sessionError && !user) {
      router.push('/login?redirect=/settings');
    }
  }, [loadingUser, user, sessionError, router]);

  // Load privacy settings from profiles.settings JSONB
  useEffect(() => {
    if (!user) return;
    fetchPrivacySettings().then((result) => {
      if (result) setPrivacySettings(result);
    });
  }, [user]);

  const handleTogglePrivacy = async (
    key: 'profileVisible' | 'shareActivityData'
  ): Promise<void> => {
    const prev = { ...privacySettings };
    setPrivacySettings({ ...privacySettings, [key]: !privacySettings[key] }); // optimistic
    const result = await togglePrivacySetting(key, prev, csrfToken);
    if (!result) {
      setPrivacySettings(prev); // revert
    }
  };

  const handleResetProfile = (): void => setProfileData(original);

  const handleSaveProfile = async (): Promise<void> => {
    setIsSaving(true);
    try {
      if (await saveProfile(profileData, csrfToken, refresh, original))
        setOriginal(profileData);
    } finally {
      setIsSaving(false);
    }
  };

  const handleAvatarUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = await uploadAvatar(file, csrfToken, refresh);
    if (url) {
      setProfileData((prev) => ({ ...prev, profile_image_url: url }));
    }
  };

  const handleChangePassword = async (): Promise<void> => {
    setIsSaving(true);
    try {
      const success = await changePassword(passwordData, user?.email || '');
      if (success) {
        setPasswordData({
          currentPassword: '',
          newPassword: '',
          confirmPassword: '',
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportData = async (): Promise<void> => {
    setIsExporting(true);
    try {
      await exportUserData(csrfToken);
    } finally {
      setIsExporting(false);
    }
  };

  const handleDeleteAccount = async (): Promise<void> => {
    await deleteAccount(csrfToken);
  };

  const handleSendVerificationCode = async (): Promise<void> => {
    setIsSaving(true);
    try {
      const success = await sendVerificationCode(user?.phone || '', csrfToken);
      if (success) {
        setVerificationPhoneNumber(user?.phone || '');
        setShowVerificationDialog(true);
        setVerificationCode('');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleVerifyCode = async (): Promise<void> => {
    setIsSaving(true);
    try {
      const success = await verifyPhoneCode(verificationCode, csrfToken);
      if (success) {
        setShowVerificationDialog(false);
        setVerificationCode('');
        refresh();
      } else {
        setVerificationCode('');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleResendCode = async (): Promise<void> => {
    setIsSaving(true);
    try {
      const success = await resendVerificationCode(
        verificationPhoneNumber,
        csrfToken
      );
      if (success) {
        setVerificationCode('');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancelVerification = (): void => {
    setShowVerificationDialog(false);
    setVerificationCode('');
    toast.error('Verification cancelled');
  };

  const handleAddPhoneNumber = (): void => {
    setActiveSection('profile');
    toast('Please add your phone number in the Profile section first');
  };

  const handleUpdatePhoneNumber = (): void => {
    setActiveSection('profile');
  };

  return {
    router,
    user,
    loadingUser,
    retrySession: refresh,
    sessionError,
    activeSection,
    setActiveSection,
    isExporting,
    showDeleteConfirm,
    setShowDeleteConfirm,
    isSaving,
    verificationCode,
    setVerificationCode,
    showVerificationDialog,
    verificationPhoneNumber,
    profileData,
    setProfileData,
    passwordData,
    setPasswordData,
    twoFactorEnabled,
    setTwoFactorEnabled,
    paymentMethods,
    paymentError,
    loadingPayments,
    csrfToken,
    handleSaveProfile,
    handleResetProfile,
    handleAvatarUpload,
    handleChangePassword,
    handleExportData,
    handleDeleteAccount,
    handleSendVerificationCode,
    handleVerifyCode,
    handleResendCode,
    handleCancelVerification,
    handleAddPhoneNumber,
    handleUpdatePhoneNumber,
    privacySettings,
    handleTogglePrivacy,
  };
}
