import { getPriorityCTA, type CTAContext } from '../JobDetailsCTA';
jest.mock('../CompleteWorkCTA', () => ({ CompleteWorkCTA: () => null }));
jest.mock('../ReadyToStartCTA', () => ({ ReadyToStartCTA: () => null }));
jest.mock('../../../components/ui/StickyBottomCTA', () => ({
  StickyBottomCTA: () => null,
}));

const active = {
  job: { id: 'job', contractor_id: 'trade', status: 'in_progress' },
  userId: 'trade',
  isContractor: true,
  isOwner: false,
  escrowStatus: 'held',
  contractStatus: 'accepted',
  navigation: { navigate: jest.fn() },
  bidsArray: [],
  afterPhotoCount: 2,
} as unknown as CTAContext;
it('keeps an ordinary visit actionable and passes the number of photos uploaded', () => {
  const result = getPriorityCTA(active);
  expect(result?.props).toMatchObject({ jobId: 'job', afterPhotoCount: 2 });
});
it('does not offer completion during payment review', () => {
  expect(getPriorityCTA({ ...active, escrowStatus: 'disputed' })).toBeNull();
  expect(
    getPriorityCTA({
      ...active,
      contractorAction: { kind: 'dispute' } as CTAContext['contractorAction'],
    })
  ).toBeNull();
});
it('keeps the before-photos button available for a funded visit', () => {
  const result = getPriorityCTA({
    ...active,
    job: { ...active.job, status: 'assigned' },
    beforePhotoCount: 0,
  });
  expect(result?.props).toMatchObject({
    testID: 'before-photos',
    buttonText: 'Upload Before Photos',
  });
  (result?.props as { onPress: () => void }).onPress();
  expect(active.navigation.navigate).toHaveBeenCalledWith('PhotoUpload', {
    jobId: 'job',
    photoType: 'before',
  });
});
