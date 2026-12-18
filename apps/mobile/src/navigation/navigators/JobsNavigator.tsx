import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { JobsStackParamList } from '../types';

// Import existing screens
import { JobsScreen } from '../../screens/JobsScreen';
import { JobDetailsScreen } from '../../screens/job-details';
import JobPostingScreen from '../../screens/JobPostingScreen';
// 2026-05-23: PostJobWizardScreen retired. Silver-mode users now use
// JobPostingScreen with the silverMode prop plumbed through to
// JobPostingFormFields (1.35× scale + ≥56pt touch targets) instead
// of being routed to a separate 3-step wizard that duplicated this
// screen's validation + submit pipeline.
import BidSubmissionScreen from '../../screens/BidSubmissionScreen';
import { PaymentScreen } from '../../screens/PaymentScreen';
import AddPaymentMethodScreen from '../../screens/payment-methods/AddPaymentMethodScreen';
import { JobTimelineScreen } from '../../screens/job-details/JobTimelineScreen';
import { QuoteAmendmentsScreen } from '../../screens/job-details/QuoteAmendmentsScreen';
import { DisputeScreen } from '../../screens/DisputeScreen';
import { RetainedDisputesScreen } from '../../screens/RetainedDisputesScreen';
import { DisputeDetailsScreen } from '../../screens/DisputeDetailsScreen';
import { ContractorPaymentDetailsScreen } from '../../screens/ContractorPaymentDetailsScreen';
import { VisitDetailsScreen } from '../../screens/VisitDetailsScreen';
import { JobWorkWindowScreen } from '../../screens/JobWorkWindowScreen';
import { BidReviewScreen } from '../../screens/BidReviewScreen';
import { HomeownerPhotoReviewScreen } from '../../screens/job-details/HomeownerPhotoReviewScreen';
import { JobPhotoUploadScreen } from '../../screens/job-details/JobPhotoUploadScreen';
import { ContractViewScreen } from '../../screens/job-details/ContractViewScreen';
import { ContractPreparationScreen } from '../../screens/job-details/ContractPreparationScreen';
import { ReviewSubmissionScreen } from '../../screens/job-details/ReviewSubmissionScreen';
// 2026-07-02 P1-9: JobSignOffScreen deleted. It had been a redirect stub
// to PhotoReview since audit-52 (2026-05-26). Verified before removal:
// zero navigate('JobSignOff') call sites, no deep-link path, no
// notification route, and no persisted navigation state that could
// rehydrate the old route. HomeownerPhotoReviewScreen (route
// 'PhotoReview') is the canonical homeowner completion-review surface.
import { ExploreMapScreen } from '../../screens/explore-map/ExploreMapScreen';
import JobEditScreen from '../../screens/job-form/JobEditScreen';

// Import error boundary wrapper
import { withScreenErrorBoundary } from '../../components/ErrorBoundaryProvider';

// ============================================================================
// SCREEN WRAPPERS WITH ERROR BOUNDARIES
// ============================================================================

const SafeJobsScreen = withScreenErrorBoundary(JobsScreen, 'Jobs List', {
  fallbackRoute: 'Main',
});

const SafeJobDetailsScreen = withScreenErrorBoundary(
  JobDetailsScreen,
  'Job Details',
  { fallbackRoute: 'JobsList' }
);

const SafeJobPostingScreen = withScreenErrorBoundary(
  JobPostingScreen,
  'Job Posting',
  { fallbackRoute: 'JobsList' }
);

const SafeBidSubmissionScreen = withScreenErrorBoundary(
  BidSubmissionScreen,
  'Bid Submission',
  { fallbackRoute: 'JobDetails' }
);

const SafePaymentScreen = withScreenErrorBoundary(PaymentScreen, 'Payment', {
  fallbackRoute: 'JobDetails',
});

const SafeAddPaymentMethodScreen = withScreenErrorBoundary(
  AddPaymentMethodScreen,
  'Add Payment Method',
  { fallbackRoute: 'JobsList' }
);

const SafeJobTimelineScreen = withScreenErrorBoundary(
  JobTimelineScreen,
  'Job Timeline',
  { fallbackRoute: 'JobDetails' }
);

const SafeDisputeScreen = withScreenErrorBoundary(DisputeScreen, 'Dispute', {
  fallbackRoute: 'JobDetails',
});
const SafeRetainedDisputesScreen = withScreenErrorBoundary(
  RetainedDisputesScreen,
  'Retained disputes',
  { fallbackRoute: 'JobsList' }
);
const SafeDisputeDetailsScreen = withScreenErrorBoundary(
  DisputeDetailsScreen,
  'Dispute details',
  {
    fallbackRoute: 'JobsList',
  }
);

const SafeBidReviewScreen = withScreenErrorBoundary(
  BidReviewScreen,
  'Bid Review',
  { fallbackRoute: 'JobDetails' }
);

const SafePhotoReviewScreen = withScreenErrorBoundary(
  HomeownerPhotoReviewScreen,
  'Photo Review',
  { fallbackRoute: 'JobDetails' }
);

const SafePhotoUploadScreen = withScreenErrorBoundary(
  JobPhotoUploadScreen,
  'Photo Upload',
  { fallbackRoute: 'JobDetails' }
);

const SafeContractViewScreen = withScreenErrorBoundary(
  ContractViewScreen,
  'Contract View',
  { fallbackRoute: 'JobDetails' }
);

const SafeContractPreparationScreen = withScreenErrorBoundary(
  ContractPreparationScreen,
  'Contract Preparation',
  { fallbackRoute: 'JobDetails' }
);

const SafeReviewSubmissionScreen = withScreenErrorBoundary(
  ReviewSubmissionScreen,
  'Review Submission',
  { fallbackRoute: 'JobDetails' }
);

const SafeExploreMapScreen = withScreenErrorBoundary(
  ExploreMapScreen,
  'Job Map',
  { fallbackRoute: 'JobsList' }
);

const SafeJobEditScreen = withScreenErrorBoundary(JobEditScreen, 'Edit Job', {
  fallbackRoute: 'JobDetails',
});

// ============================================================================
// JOBS NAVIGATOR
// ============================================================================

const JobsStack = createNativeStackNavigator<JobsStackParamList>();
const SafeQuoteAmendmentsScreen = withScreenErrorBoundary(
  QuoteAmendmentsScreen,
  'Quote amendments',
  { fallbackRoute: 'JobsList' }
);

const JobsNavigator: React.FC = () => {
  return (
    <JobsStack.Navigator
      initialRouteName='JobsList'
      screenOptions={{
        headerShown: false,
        gestureEnabled: true,
        animation: 'slide_from_right',
      }}
    >
      <JobsStack.Screen
        name='QuoteAmendments'
        component={SafeQuoteAmendmentsScreen}
      />
      <JobsStack.Screen
        name='JobsList'
        component={SafeJobsScreen}
        options={{
          title: 'Jobs',
          headerShown: false,
        }}
      />

      <JobsStack.Screen
        name='JobDetails'
        component={SafeJobDetailsScreen}
        options={{
          title: 'Job Details',
          headerShown: false,
          gestureEnabled: true,
        }}
      />

      <JobsStack.Screen
        name='JobPosting'
        getId={({ params }) => params?.photoDraftKey}
        component={SafeJobPostingScreen}
        options={{
          title: 'Post a Job',
          presentation: 'modal',
          gestureEnabled: true,
        }}
      />
      <JobsStack.Screen
        name='BidSubmission'
        component={SafeBidSubmissionScreen}
        options={{
          title: 'Submit Bid',
          presentation: 'modal',
          gestureEnabled: true,
        }}
      />
      <JobsStack.Screen
        name='AddPaymentMethod'
        component={SafeAddPaymentMethodScreen}
        options={{ title: 'Add payment method' }}
      />
      <JobsStack.Screen
        name='JobPayment'
        component={SafePaymentScreen as React.ComponentType<object>}
        options={{
          title: 'Payment',
          presentation: 'modal',
          gestureEnabled: true,
        }}
      />

      <JobsStack.Screen
        name='JobTimeline'
        component={SafeJobTimelineScreen as React.ComponentType<object>}
        options={{
          title: 'Job Timeline',
          headerShown: false,
          gestureEnabled: true,
        }}
      />

      <JobsStack.Screen
        name='Dispute'
        component={SafeDisputeScreen}
        options={{
          title: 'Raise Dispute',
          presentation: 'modal',
          gestureEnabled: true,
        }}
      />
      <JobsStack.Screen
        name='RetainedDisputes'
        component={SafeRetainedDisputesScreen}
        options={{ title: 'Retained disputes' }}
      />
      <JobsStack.Screen
        name='DisputeDetails'
        component={SafeDisputeDetailsScreen}
        options={{ title: 'Dispute details' }}
      />
      <JobsStack.Screen
        name='ContractorPaymentDetails'
        component={ContractorPaymentDetailsScreen}
        options={{ title: 'Payment details' }}
      />
      <JobsStack.Screen
        name='VisitDetails'
        component={VisitDetailsScreen}
        options={{ title: 'Visit details' }}
      />
      <JobsStack.Screen
        name='JobWorkWindow'
        component={JobWorkWindowScreen}
        options={{ title: 'Current work window' }}
      />
      <JobsStack.Screen
        name='BidReview'
        component={SafeBidReviewScreen}
        options={{
          title: 'Review Bids',
          headerShown: false,
          gestureEnabled: true,
        }}
      />
      <JobsStack.Screen
        name='PhotoReview'
        component={SafePhotoReviewScreen}
        options={{
          title: 'Review Work',
          headerShown: false,
          gestureEnabled: true,
        }}
      />
      <JobsStack.Screen
        name='PhotoUpload'
        component={SafePhotoUploadScreen}
        options={{
          title: 'Upload Photos',
          headerShown: false,
          gestureEnabled: true,
        }}
      />
      <JobsStack.Screen
        name='ContractView'
        component={SafeContractViewScreen}
        options={{
          title: 'Contract',
          headerShown: false,
          gestureEnabled: true,
        }}
      />
      <JobsStack.Screen
        name='ContractPreparation'
        component={SafeContractPreparationScreen}
        options={{
          title: 'Prepare Contract',
          presentation: 'modal',
          gestureEnabled: true,
        }}
      />
      <JobsStack.Screen
        name='ReviewSubmission'
        component={SafeReviewSubmissionScreen}
        options={{
          title: 'Leave Review',
          presentation: 'modal',
          gestureEnabled: true,
        }}
      />
      <JobsStack.Screen
        name='JobEdit'
        component={SafeJobEditScreen}
        options={{
          title: 'Edit Job',
          headerShown: false,
          gestureEnabled: true,
        }}
      />
      <JobsStack.Screen
        name='ExploreMap'
        component={SafeExploreMapScreen}
        options={{
          title: 'Browse Jobs Map',
          headerShown: false,
          gestureEnabled: true,
          animation: 'slide_from_right',
        }}
      />
    </JobsStack.Navigator>
  );
};

export default JobsNavigator;
