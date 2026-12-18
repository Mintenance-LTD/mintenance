// globals: true in vitest.config — do not import from 'vitest' directly (breaks in v4)
import { render, fireEvent } from '@testing-library/react';
import { ContractorDiscoverClient } from '../ContractorDiscoverClient';

// Mock dependencies
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => ({ get: vi.fn() }),
}));

vi.mock('next/image', () => ({
  default: ({ src, alt }: any) => <img src={src} alt={alt} />,
}));

vi.mock('@/app/contractor/components/ContractorPageWrapper', () => ({
  ContractorPageWrapper: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock('@/components/maps', () => ({
  DynamicGoogleMap: () => <div data-testid='map'>Map</div>,
}));

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(),
  },
}));

vi.mock('@mintenance/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mintenance/shared')>()),
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  },
}));

const mockJobs = [
  {
    id: 'job-1',
    title: 'Kitchen Plumbing Repair',
    description: 'Need to fix leaking pipe under kitchen sink',
    category: 'Plumbing',
    budget: 50000,
    priority: 'urgent',
    photos: ['/job1.jpg'],
    created_at: '2026-01-15T10:00:00Z',
    homeowner: {
      first_name: 'John',
      last_name: 'Smith',
      profile_image_url: '/avatar.jpg',
      rating: 4.8,
    },
    property: {
      address: '123 Main Street',
      postcode: 'SW1A 1AA',
    },
    matchScore: 95,
    building_assessments: [],
  },
  {
    id: 'job-2',
    title: 'Bathroom Renovation',
    description: 'Complete bathroom renovation needed',
    category: 'Plumbing',
    budget: 800000,
    priority: 'medium',
    photos: null,
    created_at: '2026-01-14T09:00:00Z',
    homeowner: {
      first_name: 'Jane',
      last_name: 'Doe',
      profile_image_url: null,
      rating: 4.5,
    },
    property: {
      address: '456 Oak Avenue',
      postcode: 'E1 6AN',
    },
    matchScore: 87,
    building_assessments: null,
  },
];

const mockContractorLocation = {
  latitude: 51.5074,
  longitude: -0.1278,
  city: 'London',
  address: '789 Contractor Street',
  postcode: 'W1A 1AA',
};

describe('ContractorDiscoverClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ jobIds: ['job-1'] }),
      })
    );
  });

  afterEach(() => vi.unstubAllGlobals());
  it('shows the selected search centre and filters', async () => {
    const { findByRole, getByRole } = render(
      <ContractorDiscoverClient
        jobs={mockJobs}
        contractorId='contractor-1'
        contractorLocation={mockContractorLocation}
        radiusSearchAvailable
      />
    );
    expect(await findByRole('button', { name: /Saved jobs.*1/ })).toBeDefined();
    expect(getByRole('searchbox', { name: 'Search jobs' })).toBeDefined();
    expect(getByRole('heading', { name: 'Discover jobs' })).toBeDefined();
  });

  it('restores skipped jobs without clearing the saved shortlist', async () => {
    const { findByRole, getByRole, getAllByRole } = render(
      <ContractorDiscoverClient
        jobs={mockJobs}
        contractorId='contractor-1'
        contractorLocation={mockContractorLocation}
        radiusSearchAvailable={false}
      />
    );
    const saved = await findByRole('button', { name: /Saved jobs.*1/ });
    fireEvent.click(getAllByRole('button', { name: 'Skip job' })[0]);
    fireEvent.click(getByRole('button', { name: /Restore skipped/ }));
    fireEvent.click(saved);
    expect(getByRole('button', { name: 'Unsave job' })).toBeDefined();
    expect(getAllByRole('button', { name: /^View & bid/ })).toHaveLength(1);
  });
});
