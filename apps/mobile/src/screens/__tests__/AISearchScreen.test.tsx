import React from 'react';
import { FlatList } from 'react-native';
import { render, waitFor, fireEvent } from '../..//test-utils';
import { AISearchScreen } from '../AISearchScreen';
import { AISearchService } from '../../services/AISearchService';
import { NavigationContainer } from '@react-navigation/native';
import { QueryClientProvider } from '@tanstack/react-query';
import { TrackedQueryClient as QueryClient } from '../../__tests__/setup/TrackedQueryClient';

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }) => children,
  SafeAreaView: ({ children }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  // Jest's hoisted factory must load the native mock inside the factory.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

// Mock AISearchService to prevent mobileApiClient initialization at import time
jest.mock('../../services/AISearchService', () => ({
  AISearchService: {
    search: jest.fn().mockResolvedValue([]),
    getSearchSuggestions: jest.fn().mockResolvedValue([]),
    getTrendingSearches: jest.fn().mockResolvedValue([]),
  },
}));

// Mock navigation
const mockNavigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
  setOptions: jest.fn(),
  addListener: jest.fn(() => jest.fn()),
  dispatch: jest.fn(),
  reset: jest.fn(),
  setParams: jest.fn(),
  isFocused: jest.fn(() => true),
};

jest.mock('@react-navigation/native', () => ({
  NavigationContainer: ({ children }: React.PropsWithChildren) => children,
  useNavigation: () => mockNavigation,
}));
const mockRoute = {
  key: 'test-key',
  name: 'AISearchScreen',
  params: {},
};

// Mock any services this screen might use
jest.mock('../../services/AuthService', () => ({
  signIn: jest.fn(),
  signOut: jest.fn(),
  getUser: jest.fn(),
}));

jest.mock('../../config/supabase', () => ({
  supabase: {
    auth: {
      getSession: jest.fn(() => Promise.resolve({ data: { session: null } })),
      onAuthStateChange: jest.fn(() => ({
        data: { subscription: { unsubscribe: jest.fn() } },
      })),
    },
    from: jest.fn(() => ({
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn(() => Promise.resolve({ data: null, error: null })),
    })),
  },
}));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false },
    mutations: { retry: false },
  },
});

const renderScreen = (props = {}) => {
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <AISearchScreen
          navigation={mockNavigation}
          route={mockRoute}
          {...props}
        />
      </NavigationContainer>
    </QueryClientProvider>
  );
};

describe('AISearchScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should render without crashing', async () => {
    const { queryAllByText } = renderScreen();

    await waitFor(() => {
      // Screen renders multiple text nodes (e.g. "Trending searches")
      expect(queryAllByText(/./i).length).toBeGreaterThan(0);
    });
  });

  it('describes the contractor-only keyword search available in beta', async () => {
    const { getByText, getByLabelText, queryByText } = renderScreen();
    await waitFor(() => expect(getByText('Find a contractor')).toBeTruthy());
    expect(getByLabelText('Search contractors')).toBeTruthy();
    expect(queryByText('Find anything')).toBeNull();
  });

  it('opens the returned contractor profile without a made-up match score', async () => {
    jest.mocked(AISearchService.search).mockResolvedValueOnce([
      {
        id: 'contractor-1',
        type: 'contractor',
        title: 'Example Roofing',
        description: 'Roof repairs',
        metadata: { rating: 4.5 },
      },
    ]);
    const screen = renderScreen();
    fireEvent.changeText(screen.getByLabelText('Search contractors'), 'roof');
    // Our native Jest shim renders FlatList as a host node. Exercise its real row callback.
    await waitFor(() =>
      expect(screen.UNSAFE_getByType(FlatList).props.data[0]?.id).toBe(
        'contractor-1'
      )
    );
    const { renderItem, data } = screen.UNSAFE_getByType(FlatList).props;
    const row = render(renderItem({ item: data[0], index: 0 }));
    fireEvent.press(row.getByText('Example Roofing'));
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Modal', {
      screen: 'ContractorProfile',
      params: { contractorId: 'contractor-1' },
    });
    expect(row.queryByText(/100%/)).toBeNull();
  });
  it('clearing a pending search cancels it and restores the empty state', async () => {
    jest.useFakeTimers();
    try {
      const { getByLabelText, getByText } = renderScreen();
      fireEvent.changeText(getByLabelText('Search contractors'), 'plumbing');
      fireEvent.press(getByLabelText('Clear search'));
      jest.advanceTimersByTime(500);
      await waitFor(() =>
        expect(getByText('Search by name or trade')).toBeTruthy()
      );
      expect(AISearchService.search).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
