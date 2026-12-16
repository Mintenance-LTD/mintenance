import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { JobPhotoUploadScreen } from '../../screens/job-details/JobPhotoUploadScreen';

jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }));
jest.mock('../../lib/queryClient', () => ({ queryKeys: {} }));
jest.mock('../../services/PhotoUploadService', () => ({
  PhotoUploadService: {},
}));
jest.mock('../../services/JobService', () => ({ JobService: {} }));
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(async () => ({
    canceled: false,
    assets: [{ uri: 'file:///fixture.jpg' }],
  })),
}));

it.each(['before', 'after'] as const)(
  'offers %s upload only while there is a pending photo',
  async (photoType) => {
    const props = {
      navigation: { goBack: jest.fn() },
      route: { params: { jobId: 'test', photoType } },
    } as unknown as React.ComponentProps<typeof JobPhotoUploadScreen>;
    const screen = render(<JobPhotoUploadScreen {...props} />);
    const guidance = 'Take a photo or choose one from your gallery';
    expect(screen.getByText(guidance)).toBeTruthy();
    expect(screen.queryByLabelText('Upload photos')).toBeNull();

    fireEvent.press(screen.getByLabelText('Choose from gallery'));
    expect(await screen.findByLabelText('Upload photos')).toBeEnabled();
    expect(screen.getByText('Upload 1 Photo')).toBeTruthy();
    expect(screen.queryByText(guidance)).toBeNull();

    fireEvent.press(screen.getByLabelText('Remove photo 1'));
    expect(screen.getByText(guidance)).toBeTruthy();
    expect(screen.queryByLabelText('Upload photos')).toBeNull();
  }
);
