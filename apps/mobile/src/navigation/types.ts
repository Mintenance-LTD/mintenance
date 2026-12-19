import type { NavigatorScreenParams } from '@react-navigation/native';

// ============================================================================
// ROOT STACK NAVIGATION TYPES
// ============================================================================

export type RootStackParamList = {
  // Auth flow
  Auth: NavigatorScreenParams<AuthStackParamList> | undefined;

  // Main app (tabs)
  Main: NavigatorScreenParams<RootTabParamList> | undefined;

  // Modals
  Modal: NavigatorScreenParams<ModalStackParamList> | undefined;

  // Booking screens (accessible from anywhere)
  BookingDetails: { bookingId: string };
  RescheduleBooking: { bookingId: string };
  RateBooking: { bookingId: string };
};

// ============================================================================
// TAB NAVIGATION TYPES
// ============================================================================

export type RootTabParamList = {
  HomeTab: undefined;
  JobsTab: NavigatorScreenParams<JobsStackParamList> | undefined;
  AddTab: undefined;
  BusinessTab: NavigatorScreenParams<ProfileStackParamList> | undefined;
  MessagingTab: NavigatorScreenParams<MessagingStackParamList> | undefined;
  ProfileTab: NavigatorScreenParams<ProfileStackParamList> | undefined;
};

// ============================================================================
// AUTH STACK NAVIGATION TYPES
// ============================================================================

export type AuthStackParamList = {
  // Phase 3 (2026-05-22) — brand-gradient splash, the new
  // initialRouteName of AuthNavigator (from mobile-auth.html
  // screen 01). Three CTAs: "Create account" → Welcome,
  // "Sign in" → Login, "Continue as guest" → coming-soon alert.
  Splash: undefined;
  // Phase 2 Screen 0 (2026-04-20) — pre-signup welcome/role-tile
  // landing. Reached from Splash → "Create account". Users who
  // only want to sign in tap the "Sign in" link at the bottom
  // of this screen; users who select a role tile go to Register
  // with that role pre-chosen.
  Welcome: undefined;
  // Phase 3 (2026-05-22) — HomeownerSetup (screen 08) and
  // WelcomeFirstJob (screen 10) are NOT registered as auth-stack
  // routes. They live inside Main as fullscreen modals dispatched
  // by `OnboardingGateStack` once AuthContext flips the user to
  // signed-in. See `useHomeownerSetupGate` /
  // `useWelcomeFirstJobGate` + the matching `*Modal.tsx` wrappers
  // in `components/onboarding/`.
  // `email` is set when arriving from EmailVerificationPending after a
  // successful signUp, so the user doesn't re-type their address on the
  // sign-in step. We never forward the password: email-confirm is ON,
  // so the user must click their email link before any sign-in works,
  // and stashing the cleartext password in nav params is a leak risk
  // because React Navigation may serialize state to storage when
  // deep-linking is enabled.
  Login: { email?: string } | undefined;
  // `role` is populated by the Welcome screen tile tap (Phase 2) so
  // the registration form opens with the selected role already set.
  // When null/absent (e.g. deep-link straight to Register) the form
  // falls back to the default 'homeowner'.
  Register: { role?: 'homeowner' | 'contractor' } | undefined;
  // Phase 1.2 (Branch B) — shown after signUp while the Supabase-issued
  // confirmation email is pending. Entirely driven by user action; no
  // silent polling, no session state mutations.
  EmailVerificationPending: { email: string; source?: 'signup' | 'login' };
  ForgotPassword: undefined;
  ResetPassword: { token?: string } | undefined;
  MFAVerification: { preMfaToken: string; redirectScreen?: string };
};

// ============================================================================
// JOBS STACK NAVIGATION TYPES
// ============================================================================

export type JobOrigin =
  'ProfileTab' | 'BusinessTab' | 'MessagingTab' | 'HomeTab';
export type JobsStackParamList = {
  QuoteAmendments: { jobId: string };
  JobsList: { postedId?: string } | undefined;
  JobDetails: {
    jobId: string;
    returnToTab?: JobOrigin;
    returnToDiscovery?: boolean;
    justPosted?: boolean;
  };
  JobPosting: { presetCategory?: string; photoDraftKey?: string } | undefined;
  // 2026-05-23: PostJobWizard route retired. Silver-mode users no
  // longer need a separate screen — JobPostingScreen now plumbs
  // `silverMode` down to JobPostingFormFields (1.35× scale +
  // ≥56pt touch targets). The 3-step wizard had drifted from the
  // canonical validation + submit pipeline and was deleted.
  ExploreMap: undefined;
  BidSubmission: {
    jobId: string;
    existingBidId?: string;
    returnToDiscovery?: boolean;
  };
  AddPaymentMethod: undefined;
  JobPayment: {
    jobId: string;
    amount: number;
    contractorId: string;
    contractorName?: string;
    jobTitle?: string;
    useEscrow?: boolean;
  };
  JobTimeline: { jobId: string };
  Dispute: { jobId: string; jobTitle: string };
  RetainedDisputes: undefined;
  DisputeDetails: import('../services/DisputeReader').DisputeTarget & {
    returnToTab?: JobOrigin;
  };
  ContractorPaymentDetails: { escrowId: string };
  VisitDetails: { appointmentId: string };
  JobWorkWindow: { jobId: string };
  BidReview: { jobId: string };
  PhotoReview: { jobId: string };
  PhotoUpload: { jobId: string; photoType: 'before' | 'after' };
  ContractView: { jobId: string; contractId?: string; returnToTab?: JobOrigin };
  ContractPreparation: { jobId: string; jobTitle?: string };
  ReviewSubmission: {
    jobId: string;
    contractorName?: string;
    jobTitle?: string;
  };
  // 2026-07-02 P1-9: `JobSignOff` route removed. It had been a redirect
  // stub to PhotoReview since audit-52 (2026-05-26); PhotoReview
  // (HomeownerPhotoReviewScreen) is the sole completion-review surface.
  JobEdit: { jobId: string };
};

// ============================================================================
// MESSAGING STACK NAVIGATION TYPES
// ============================================================================

export type MessagingStackParamList = {
  MessagesList: undefined;
  Messaging: {
    conversationId: string;
    jobTitle?: string;
    recipientId?: string;
    recipientName?: string;
  };
};

// ============================================================================
// PROFILE STACK NAVIGATION TYPES
// ============================================================================

export type ProfileStackParamList = {
  GettingStarted: undefined;
  ProfileMain: undefined;
  EditProfile: undefined;
  // BusinessHub is the initial screen of the BusinessNavigator (contractor
  // "Business" tab). Listed here because BusinessNavigator re-uses
  // ProfileStackParamList for type-safe screen registration.
  BusinessHub: undefined;
  NotificationSettings: undefined;
  PaymentMethods: undefined;
  AddPaymentMethod: undefined;
  // AddPaymentMethodV2: removed 2026-04-25. V2 became the canonical
  // AddPaymentMethod screen — the legacy raw-CardField implementation
  // was the only thing that needed the V2 disambiguator.
  // ContractorPayouts: removed — Payouts in BusinessNavigator handles this
  HelpCenter: undefined;
  // R3 #20 of RETENTION_ROADMAP_2026.md — 60-second how-to catalogue.
  // The screen had been built but was orphaned (no navigator entry)
  // until 2026-05-23. Reachable from HelpCenter "Video Tutorials"
  // and any deep link wanting the in-app library.
  LearningCards: undefined;
  InvoiceManagement: undefined;
  // CreateInvoice can be opened blank, in edit mode (`invoiceId`), or
  // pre-filled from time-tracking (`initialLineItems`). The two pre-fill
  // modes are mutually exclusive but the type doesn't enforce that —
  // CreateInvoiceScreen prefers `invoiceId` if both are passed.
  CreateInvoice:
    | {
        invoiceId?: string;
        // Audit P1 #14 (2026-04-25): wired from TimeTrackingScreen so a
        // contractor can pre-fill an invoice from their billable hours.
        initialLineItems?: {
          description: string;
          quantity: string;
          rate: string;
        }[];
        // Optional contextual prefill — sourced from the most-tracked
        // job in the time-entry aggregate.
        clientName?: string;
        jobRef?: string;
      }
    | undefined;
  InvoiceDetail: { invoiceId: string };
  CRMDashboard: undefined;
  AddClient: undefined;
  ClientDetail: { client: Record<string, unknown> }; // ClientData — use ClientData type directly in ClientDetailScreen
  QuoteDetail: { quoteId: string };
  QuoteAmendmentPreparation: { quoteId: string };
  QuoteTemplates: undefined;
  FinanceDashboard: undefined;
  ServiceAreas: undefined;
  QuoteBuilder: undefined;
  CreateQuote: { jobId?: string };
  QuickQuote: { jobId?: string; clientName?: string; clientPhone?: string };
  ContractorCardEditor: undefined;
  ContractorVerification: undefined;
  VerificationStatus: undefined;
  MyPublicProfile: undefined;
  BusinessProfile: undefined;
  Properties: undefined;
  PropertyDetail: { propertyId: string };
  PropertyRepair: { propertyId: string; jobId: string };
  PortfolioInbox: { ticketId?: string; orgId?: string } | undefined;
  AgencyCrm: undefined;
  AgencyPrivateWork: { viewer: 'landlord' | 'contractor' };
  PropertyInspection: { propertyId: string; reportId: string };
  EditProperty: { propertyId: string };
  PropertyAssessment:
    { propertyId?: string; propertyAddress?: string } | undefined;
  AddProperty: undefined;
  /** Choose which room to film before the recorder opens. */
  RoomPicker: { propertyId: string; propertyName?: string };
  VideoCapture:
    | {
        assessmentId?: string;
        propertyId?: string;
        walkthrough?: boolean;
        /** Set by RoomPicker — scopes the guidance and the assessment. */
        roomId?: string;
        roomName?: string;
        roomType?: string;
      }
    | undefined;
  WalkthroughResult: {
    assessment: Record<string, unknown>;
    frameCount?: number;
    framesAssessed?: number;
    /** Stored keyframes in index order; findings hold a sourceFrameIndex. */
    frameUrls?: string[];
  };
  /** Past surveys for a property, optionally narrowed to one room. */
  AssessmentHistory: {
    propertyId: string;
    roomId?: string;
    roomName?: string;
  };
  /** Re-open one saved survey. */
  AssessmentDetail: {
    assessmentId: string;
    title?: string;
    propertyId?: string;
  };
  PhotoUpload: { jobId: string; photoType: 'before' | 'after' };
  Calendar: undefined;
  Reviews: undefined;
  // R7 #19 — contractor right-of-reply (48h moderation).
  ReplyToReview: {
    reviewId: string;
    reviewerName: string;
    reviewComment: string;
    rating: number;
  };
  PaymentHistory: undefined;
  Subscription: undefined;
  // R5 deferred #6 — mobile Home Health (£9.99/mo) subscribe flow
  HomeHealthSubscribe: undefined;
  Financials: undefined;
  SettingsHub: undefined;
  // Optional jobId opens the form pre-bound to a specific job — used
  // by the contractor job-detail "Log Expense for this Job" CTA so the
  // expense lands with `contractor_expenses.job_id` set instead of as a
  // standalone bookkeeping row (audit finding #9).
  Expenses: { jobId?: string; jobTitle?: string } | undefined;
  Documents: undefined;
  Certifications: undefined;
  DBSCheck: undefined;
  TimeTracking: undefined;
  AddTimeEntry: undefined;
  AddCertification: undefined;
  Reporting: undefined;
  Payouts: undefined;
  BookingStatus: undefined;
  // Contractor feature parity screens
  Insurance: undefined;
  Team: undefined;
  Marketing: undefined;
  MarketInsights: undefined;
  // Social/Connections: ARCHIVED - contractor-discovery feature removed
  Training: undefined;
  // PortfolioGallery: REMOVED - screen is archived, type entry cleaned up
  EscrowDashboard: undefined;
  // Favorites: ARCHIVED - contractor-discovery feature removed
  // GDPR/Account management screens
  MFASecurity: undefined;
  // Biometric (Face ID / Fingerprint) sign-in management — the
  // BiometricSettings component was built + tested but never mounted;
  // wired through SettingsHub → Account & Security (2026-06-15).
  BiometricSettings: undefined;
  DataExport: undefined;
  DeleteAccount: undefined;
  // Newer settings screens that previously had no nav target — wired
  // through SettingsHub. AccessibilitySettings is the silver-mode
  // toggle (R3 #5a), NotificationPreferences is the granular per-event
  // opt-in surface (R2) backed by /api/user/notification-preferences;
  // distinct from the older NotificationSettings route which is the
  // legacy push/email/marketing toggle screen.
  AccessibilitySettings: undefined;
  NotificationPreferences: undefined;
};

// ============================================================================
// MODAL STACK NAVIGATION TYPES
// ============================================================================

export type ModalStackParamList = {
  ServiceRequest:
    | {
        propertyId?: string;
        priority?: 'low' | 'medium' | 'high';
        draft?: {
          category: string;
          title: string;
          description: string;
          roomIds: string[];
          timing: string;
        };
      }
    | undefined;
  EmergencyJob: { propertyId?: string } | undefined;
  // Tier 1 step 7 (2026-04-19 onboarding audit) — live-capture
  // selfie screen for new contractors. Front camera only, no
  // library picker. Takes no params.
  SelfieCapture: undefined;
  CreateQuote: { jobId?: string };
  QuickQuote: { jobId?: string; clientName?: string; clientPhone?: string };
  MeetingSchedule: {
    rescheduleMeetingId?: string;
    jobId?: string;
    contractorId: string;
    contractorName?: string;
  };
  MeetingDetails: {
    meetingId: string;
  };
  ContractorProfile: {
    contractorId: string;
    contractorName?: string;
    /**
     * Origin context for the profile view. `bidReview` enables the
     * Accept / Reject / Message bid actions on the profile; `general`
     * (default) shows the discovery CTAs only.
     */
    source?: 'bidReview' | 'general';
    /** Required when `source === 'bidReview'` so the screen can act on the bid. */
    jobId?: string;
    /** Required when `source === 'bidReview'`. */
    bidId?: string;
  };
  // EnhancedHome removed 2026-05-22 (audit F2) — orphan stub screen
  // with 100% hardcoded data. Re-add when the underlying view model
  // is wired to real APIs.
  Notifications: undefined;
  AIAssessment: undefined;
  AISearch: undefined;
  QuickJobPost: {
    postedId?: string;
    propertyId: string;
    propertyName: string;
    propertyAddress: string;
    category: string;
    urgency: string;
  };
};

// ============================================================================
// NAVIGATION PROP HELPERS
// ============================================================================

// Use these types to type your navigation props in screens:
//
// Example usage in a screen:
//
// import type { NativeStackScreenProps } from '@react-navigation/native-stack';
// import type { RootStackParamList } from './types';
//
// type Props = NativeStackScreenProps<RootStackParamList, 'BookingDetails'>;
//
// export const BookingDetailsScreen = ({ route, navigation }: Props) => {
//   const { bookingId } = route.params;
//   ...
// }

declare global {
  namespace ReactNavigation {
    // React Navigation requires an interface here for global declaration merging.
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface RootParamList extends RootStackParamList {}
  }
}
