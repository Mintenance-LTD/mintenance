import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { EmergencyJobScreen } from '../EmergencyJobScreen';
import { JobService } from '../../../services/JobService';

jest.mock('expo-crypto', () => ({
  randomUUID: () => '00000000-0000-4000-8000-000000000067',
}));

jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'homeowner' } }),
}));
jest.mock('../../../lib/queryClient', () => ({}));
jest.mock('../../../utils/mobileApiClient', () => ({}));
jest.mock('../../../hooks/usePhoneVerificationGate', () => ({
  usePhoneVerificationGate: () => ({ visible: false }),
}));
jest.mock('../../../components/verification/PhoneVerificationBanner', () => ({
  PhoneVerificationBanner: () => null,
}));
jest.mock('../../../components/verification/PhoneVerificationModal', () => ({
  PhoneVerificationModal: () => null,
}));
jest.mock('../../../services/JobService', () => ({
  JobService: { createJob: jest.fn() },
}));
jest.mock('../../../services/LocationService', () => ({
  LocationService: { getCurrentLocation: jest.fn().mockResolvedValue(null) },
}));
jest.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: [{ id: 'property', address: '1 Example Road' }] }),
  useMutation: ({ mutationFn }: { mutationFn: () => Promise<unknown> }) => ({
    mutate: mutationFn,
    isPending: false,
  }),
  useQueryClient: () => ({}),
}));

function openForm() {
  return render(<EmergencyJobScreen navigation={{} as never} route={{}} />);
}

it('shows gas emergency contacts without offering gas jobs or voice notes', () => {
  const screen = openForm();
  expect(screen.getByText(/0800 111 999.*0800 002 001/)).toBeTruthy();
  expect(screen.queryByLabelText('Gas smell')).toBeNull();
  expect(screen.queryByLabelText('Record a voice note')).toBeNull();
  expect(screen.getByLabelText('Post emergency job')).toBeDisabled();
});

it('requires an explicit repair selection before sending an urgent request', async () => {
  const screen = openForm();
  fireEvent.press(screen.getByLabelText('Leak / flood'));
  fireEvent.press(screen.getByLabelText('Post emergency job'));
  await waitFor(() =>
    expect(JobService.createJob).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'plumbing',
        urgency: 'emergency',
        property_id: 'property',
      })
    )
  );
});
