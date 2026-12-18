/** The dashboard keys this suggestion by account so a new sign-in starts fresh. */
import React, { useEffect, useState } from 'react';
import { SetupSuggestion } from './SetupSuggestion';
import { useAuth } from '../../contexts/AuthContext';
import { useOnboardingGate } from '../../hooks/useOnboardingGate';
import { usePushSoftAskGate } from '../../hooks/usePushSoftAskGate';
import { useFirstPropertyGate } from '../../hooks/useFirstPropertyGate';
import { useLocationSoftAskGate } from '../../hooks/useLocationSoftAskGate';
import { useServiceAreaGate } from '../../hooks/useServiceAreaGate';
import { useIdentitySetupGate } from '../../hooks/useIdentitySetupGate';
import { useBackgroundCheckGate } from '../../hooks/useBackgroundCheckGate';
import { useSelfieCaptureGate } from '../../hooks/useSelfieCaptureGate';
import { useStripeConnectPromptGate } from '../../hooks/useStripeConnectPromptGate';
import { useAlwaysLocationSoftAskGate } from '../../hooks/useAlwaysLocationSoftAskGate';
// Phase 3 (2026-05-22) — two new fullscreen onboarding modals from
// `.design-bundle/.../redesign-v2/mobile-auth.html` screens 08 + 10.
// HomeownerSetup captures property type + concern tags; WelcomeFirstJob
// is the celebratory finale that closes the onboarding chain.
import { useHomeownerSetupGate } from '../../hooks/useHomeownerSetupGate';
import { useWelcomeFirstJobGate } from '../../hooks/useWelcomeFirstJobGate';
import { OnboardingModal } from './OnboardingModal';
import { PushSoftAskModal } from './PushSoftAskModal';
import { useOnboardingAudience } from '../../hooks/useOnboardingAudience';
import { FirstPropertyPromptModal } from './FirstPropertyPromptModal';
import { LocationSoftAskModal } from './LocationSoftAskModal';
import { ServiceAreaPromptModal } from './ServiceAreaPromptModal';
import { IdentitySetupPromptModal } from './IdentitySetupPromptModal';
import { BackgroundCheckPromptModal } from './BackgroundCheckPromptModal';
import { SelfieCapturePromptModal } from './SelfieCapturePromptModal';
import { StripeConnectPromptModal } from './StripeConnectPromptModal';
import { AlwaysLocationSoftAskModal } from './AlwaysLocationSoftAskModal';
import { HomeownerSetupModal } from './HomeownerSetupModal';
import { WelcomeFirstJobModal } from './WelcomeFirstJobModal';

export const OnboardingGateStack: React.FC = () => {
  const { user } = useAuth();
  const [opened, setOpened] = useState(false);
  const [setupAccount, setSetupAccount] = useState<string | null>(null);
  const pauseForSetup = () => setSetupAccount(user?.id ?? null);
  const audience = useOnboardingAudience();
  const ownerPromptsAllowed = audience.audience === 'contractor';
  const onboarding = useOnboardingGate(audience.audience);
  const firstProperty = useFirstPropertyGate();
  const locationSoftAsk = useLocationSoftAskGate();
  const serviceArea = useServiceAreaGate();
  const identitySetup = useIdentitySetupGate();
  const backgroundCheck = useBackgroundCheckGate();
  const selfieCapture = useSelfieCaptureGate();
  const pushSoftAsk = usePushSoftAskGate();
  const stripeConnect = useStripeConnectPromptGate();
  const alwaysLocation = useAlwaysLocationSoftAskGate();
  const homeownerSetup = useHomeownerSetupGate();
  const welcomeFirstJob = useWelcomeFirstJobGate();

  // Offer one setup step. A late permission check must never interrupt
  // the dashboard or replace a form the user has chosen to open.
  const eligible = {
    Onboarding: onboarding.shouldShow,
    PushSoftAsk: pushSoftAsk.shouldShow,
    FirstProperty: firstProperty.shouldShow,
    LocationSoftAsk: locationSoftAsk.shouldShow,
    ServiceArea: ownerPromptsAllowed && serviceArea.shouldShow,
    IdentitySetup: identitySetup.shouldShow,
    BackgroundCheck: backgroundCheck.shouldShow,
    SelfieCapture: selfieCapture.shouldShow,
    StripeConnect: ownerPromptsAllowed && stripeConnect.shouldShow,
    AlwaysLocation: alwaysLocation.shouldShow,
    HomeownerSetup: homeownerSetup.shouldShow,
    WelcomeFirstJob: welcomeFirstJob.shouldShow,
  };
  const [selected, setSelected] = useState<keyof typeof eligible | null>(null);
  const ready =
    onboarding.ready && audience.ready && !!audience.audience && !!user;
  const next = (Object.keys(eligible) as (keyof typeof eligible)[]).find(
    (key) => eligible[key]
  );
  useEffect(() => {
    if (ready && !selected && next) setSelected(next);
  }, [ready, selected, next]);

  if (
    !ready ||
    !audience.audience ||
    !selected ||
    !eligible[selected] ||
    setupAccount === user?.id
  )
    return null;

  if (!opened) {
    const dismiss = {
      Onboarding: onboarding.dismiss,
      PushSoftAsk: pushSoftAsk.dismiss,
      FirstProperty: firstProperty.dismiss,
      LocationSoftAsk: locationSoftAsk.dismiss,
      ServiceArea: serviceArea.dismiss,
      IdentitySetup: identitySetup.dismiss,
      BackgroundCheck: backgroundCheck.dismiss,
      SelfieCapture: selfieCapture.dismiss,
      StripeConnect: stripeConnect.dismiss,
      AlwaysLocation: alwaysLocation.dismiss,
      HomeownerSetup: homeownerSetup.dismiss,
      WelcomeFirstJob: welcomeFirstJob.dismiss,
    }[selected];
    return (
      <SetupSuggestion
        step={selected}
        onOpen={() => setOpened(true)}
        onDismiss={() => {
          pauseForSetup();
          void dismiss();
        }}
      />
    );
  }

  return (
    <>
      <OnboardingModal
        audience={audience.audience}
        visible={selected === 'Onboarding'}
        userRole={user?.role || 'homeowner'}
        onDismiss={onboarding.dismiss}
        onComplete={onboarding.complete}
      />
      <FirstPropertyPromptModal
        visible={selected === 'FirstProperty'}
        onDismiss={firstProperty.dismiss}
        onAfterNavigate={pauseForSetup}
      />
      <LocationSoftAskModal
        visible={selected === 'LocationSoftAsk'}
        permissionStatus={locationSoftAsk.permissionStatus}
        onAllow={locationSoftAsk.allowLocation}
        onDismiss={locationSoftAsk.dismiss}
        onOpenSettings={locationSoftAsk.openSystemSettings}
      />
      <ServiceAreaPromptModal
        visible={selected === 'ServiceArea'}
        onDismiss={serviceArea.dismiss}
        onAfterNavigate={pauseForSetup}
      />
      <IdentitySetupPromptModal
        visible={selected === 'IdentitySetup'}
        onDismiss={identitySetup.dismiss}
        onAfterNavigate={pauseForSetup}
      />
      <BackgroundCheckPromptModal
        visible={selected === 'BackgroundCheck'}
        onDismiss={backgroundCheck.dismiss}
        onAfterNavigate={backgroundCheck.refresh}
      />
      <SelfieCapturePromptModal
        visible={selected === 'SelfieCapture'}
        onDismiss={selfieCapture.dismiss}
        onAfterNavigate={pauseForSetup}
      />
      <PushSoftAskModal
        userRole={user?.role}
        visible={selected === 'PushSoftAsk'}
        permissionStatus={pushSoftAsk.permissionStatus}
        onAllow={pushSoftAsk.allowNotifications}
        onDismiss={pushSoftAsk.dismiss}
        onOpenSettings={pushSoftAsk.openSystemSettings}
      />
      <StripeConnectPromptModal
        visible={selected === 'StripeConnect'}
        onDismiss={stripeConnect.dismiss}
        onAfterNavigate={pauseForSetup}
      />
      <AlwaysLocationSoftAskModal
        visible={selected === 'AlwaysLocation'}
        permissionStatus={alwaysLocation.permissionStatus}
        onAllow={alwaysLocation.allowAlways}
        onDismiss={alwaysLocation.dismiss}
        onOpenSettings={alwaysLocation.openSystemSettings}
      />
      <HomeownerSetupModal
        visible={selected === 'HomeownerSetup'}
        onDismiss={homeownerSetup.dismiss}
      />
      <WelcomeFirstJobModal
        visible={selected === 'WelcomeFirstJob'}
        onDismiss={welcomeFirstJob.dismiss}
      />
    </>
  );
};
