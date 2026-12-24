// Only linked by with-photo-fixture.cjs on disposable Detox workers. This
// screen has no authenticated data, real job ID, signature or payment record.
import React, { useEffect, useState } from 'react';
import { Image, Linking, Pressable, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as SplashScreen from 'expo-splash-screen';
import {
  getPriorityCTA,
  type CTAContext,
} from '../../src/screens/job-details/JobDetailsCTA';
import { JobPhotoUploadScreen } from '../../src/screens/job-details/JobPhotoUploadScreen';
import { PhotoReviewControls } from '../../src/screens/job-details/components/PhotoReviewControls';
import { BeforeAfterSliderView } from '../../src/screens/job-details/components/BeforeAfterSliderView';

const jobId = 'local-photo-component-only';
type PhotoType = 'before' | 'after';

const bundledPhotos = () => ({
  before: Image.resolveAssetSource(require('../../assets/logo-mark.png')).uri,
  after: Image.resolveAssetSource(require('../../assets/icon.png')).uri,
});

function ReviewFixture({
  photos,
}: {
  photos: ReturnType<typeof bundledPhotos>;
}) {
  const [changes, setChanges] = useState(false);
  const [comment, setComment] = useState('');
  const forbidden = () => {
    throw new Error('The standalone fixture cannot submit work decisions');
  };
  return (
    <GestureHandlerRootView style={{ flex: 1, justifyContent: 'center' }}>
      {!changes && (
        <BeforeAfterSliderView
          photoPairs={[
            {
              before: { id: 'before', url: photos.before },
              after: { id: 'after', url: photos.after },
            },
          ]}
          activePairIndex={0}
          onSelectPair={forbidden}
        />
      )}
      <PhotoReviewControls
        showChangesForm={changes}
        changesComment={comment}
        submitting={false}
        onShowChangesForm={() => setChanges(true)}
        onCancelChanges={() => setChanges(false)}
        onChangesCommentChange={setComment}
        onApprove={forbidden}
        onRequestChanges={forbidden}
      />
    </GestureHandlerRootView>
  );
}

export function PhotoFixture({
  photos,
}: {
  photos?: ReturnType<typeof bundledPhotos>;
}) {
  const [client] = useState(() => new QueryClient());
  const [photo, setPhoto] = useState<PhotoType>();
  const [phase, setPhase] = useState<PhotoType>('before');
  const [review, setReview] = useState(false);
  const navigation = {
    goBack: () => setPhoto(undefined),
    navigate(route: string, params: { jobId: string; photoType: PhotoType }) {
      if (
        route !== 'PhotoUpload' ||
        params.jobId !== jobId ||
        params.photoType !== phase
      ) {
        throw new Error('Unexpected photo navigation');
      }
      setPhoto(params.photoType);
    },
  };
  const props = {
    navigation,
    route: { params: { jobId, photoType: photo } },
  } as unknown as React.ComponentProps<typeof JobPhotoUploadScreen>;
  // UI input only. The signed-in dashboard and job details continue to
  // consume the real server action, including its payment-review hold.
  const cta = getPriorityCTA({
    job: {
      id: jobId,
      status: phase === 'before' ? 'assigned' : 'in_progress',
      contractor_id: 'local-trade',
    },
    isContractor: true,
    isOwner: false,
    userId: 'local-trade',
    contractStatus: 'accepted',
    contractorAction: { kind: 'photos', label: 'Upload before photos' },
    beforePhotoCount: 0,
    afterPhotoCount: 0,
    bidsArray: [],
    navigation,
  } as unknown as CTAContext);
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={client}>
        {review ? (
          <ReviewFixture photos={photos ?? bundledPhotos()} />
        ) : photo ? (
          <JobPhotoUploadScreen {...props} />
        ) : (
          <View style={{ flex: 1, padding: 40, justifyContent: 'center' }}>
            <Text testID='photo-fixture'>Standalone photo screen test</Text>
            <Pressable
              testID='photo-fixture-after'
              accessibilityRole='button'
              onPress={() => setPhase('after')}
              style={{ paddingVertical: 24 }}
            >
              <Text>Preview after photos</Text>
            </Pressable>
            <Pressable
              testID='photo-fixture-review'
              accessibilityRole='button'
              onPress={() => setReview(true)}
              style={{ paddingVertical: 16 }}
            >
              <Text>Preview photo comparison</Text>
            </Pressable>
            {cta}
          </View>
        )}
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

export function withPhotoFixture(App: React.ComponentType) {
  return function DetoxRoot() {
    const [fixture, setFixture] = useState(false);
    useEffect(() => {
      let active = true;
      function open(url: string | null) {
        if (active && url === 'mintenance://detox-photo-fixture') {
          setFixture(true);
          // A cold link can reach this host before App hides its splash.
          void SplashScreen.hideAsync().catch(() => {});
        }
      }
      const listener = Linking.addEventListener('url', ({ url }) => open(url));
      void Linking.getInitialURL()
        .then(open)
        .catch(() => {});
      return () => {
        active = false;
        listener.remove();
      };
    }, []);
    return fixture ? <PhotoFixture /> : <App />;
  };
}
