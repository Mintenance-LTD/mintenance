import {
  QueryClient,
  QueryCache,
  MutationCache,
  Query,
  Mutation,
} from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HapticService } from '../utils/haptics';
import { logger } from '../utils/logger';

// ============================================================================
// GLOBAL ERROR HANDLERS
// Errors are logged centrally. UI-level error messages should be handled
// per-component (via useQuery's onError or error state), NOT via Alert.alert
// here, because background refetch failures would interrupt the user.
// ============================================================================

const handleQueryError = (
  error: Error,
  query: Query<unknown, unknown, unknown, readonly unknown[]>
): void => {
  logger.error('Query error', {
    queryKey: query.queryKey,
    message: error instanceof Error ? error.message : String(error),
  });

  HapticService.error();
};

const handleMutationError = (
  error: Error,
  _variables: unknown,
  _context: unknown,
  mutation: Mutation<unknown, unknown, unknown, unknown>
): void => {
  logger.error('Mutation error', {
    mutationKey: mutation.options.mutationKey,
    message: error instanceof Error ? error.message : String(error),
  });

  HapticService.error();
};

// Query Cache configuration
const queryCache = new QueryCache({
  onError: handleQueryError,
});

// Mutation Cache configuration
const mutationCache = new MutationCache({
  onError: handleMutationError,
  onSuccess: (data, variables, context, mutation) => {
    // Haptic feedback for successful mutations
    HapticService.success();
  },
});

// Query Client configuration
export const queryClient = new QueryClient({
  queryCache,
  mutationCache,
  defaultOptions: {
    queries: {
      // Stale time - data considered fresh for 2 minutes
      staleTime: 2 * 60 * 1000, // 2 minutes

      // Cache time - how long unused data stays in memory before GC
      gcTime: 3 * 60 * 1000, // 3 minutes (reduced from 10 to prevent OOM)

      // Network mode - for better offline handling
      networkMode: 'offlineFirst',

      // Retry configuration
      retry: (failureCount, error: unknown) => {
        const status =
          (error as { statusCode?: number })?.statusCode ??
          (error as { status?: number })?.status;
        const name = (error as { name?: string })?.name;
        const message = (error as { message?: string })?.message;

        // Don't retry on 4xx errors (client errors)
        if (typeof status === 'number' && status >= 400 && status < 500) {
          return false;
        }
        // Don't retry if the error indicates offline state
        if (name === 'NetworkError' || (message && message.includes('fetch'))) {
          return false;
        }
        // Retry up to 3 times for other errors
        return failureCount < 3;
      },

      // Retry delay with exponential backoff
      retryDelay: (attemptIndex) =>
        Math.min(1000 * Math.pow(2, attemptIndex), 30000),

      // Refetch configuration for better mobile experience
      refetchOnWindowFocus: false, // Disabled for mobile - use manual refresh
      refetchOnReconnect: 'always', // Always refetch when coming back online
      refetchOnMount: (query) => {
        // Smart refetch: only if data is stale or error state
        return (
          query.state.isInvalidated ||
          query.state.status === 'error' ||
          !query.state.data
        );
      },

      // Prevent infinite loading loops
      refetchInterval: false,
      refetchIntervalInBackground: false,
    },
    mutations: {
      // Retry failed mutations once, but not client errors
      retry: (failureCount, error: unknown) => {
        const status =
          (error as { statusCode?: number })?.statusCode ??
          (error as { status?: number })?.status;
        const name = (error as { name?: string })?.name;

        if (typeof status === 'number' && status >= 400 && status < 500)
          return false;
        if (name === 'OfflineQueuedError') return false;
        return failureCount < 2;
      },

      // Network mode for mutations
      networkMode: 'online',

      // Retry delay for mutations
      retryDelay: (attemptIndex) =>
        Math.min(1500 * Math.pow(2, attemptIndex), 10000),
    },
  },
});

// Persistence utilities for offline support
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const CACHE_MAX_ENTRIES = 500; // keep most recent 500 entries

// AsyncStorage is plaintext. Persist only anonymous directory lists. Other
// keys, including new ones, must remain in memory or use the encrypted DB.
const isPublicList = (key: unknown): key is readonly string[] => {
  if (!Array.isArray(key) || key.length !== 3 || key[1] !== 'list')
    return false;
  const [resource, , filter] = key;
  if (resource === 'jobs') return filter === 'all' || filter === 'available';
  return (
    resource === 'contractors' &&
    typeof filter === 'string' &&
    /^[a-z][a-z0-9-]{0,48}$/.test(filter)
  );
};

let cacheGeneration = 0;

export const clearQueryCache = async (): Promise<void> => {
  cacheGeneration++;
  queryClient.clear();
  await AsyncStorage.removeItem('QUERY_CACHE');
};

export const persistQueryClient = async () => {
  try {
    const clientState = queryClient
      .getQueryCache()
      .getAll()
      .reduce(
        (acc, query) => {
          const { queryKey, state } = query;
          if (
            state.status === 'success' &&
            state.data &&
            isPublicList(queryKey)
          ) {
            acc.push({
              key: JSON.stringify(queryKey),
              data: state.data,
              dataUpdatedAt: state.dataUpdatedAt,
            });
          }
          return acc;
        },
        [] as { key: string; data: unknown; dataUpdatedAt: number }[]
      );

    // Apply TTL filter
    const now = Date.now();
    const fresh = clientState.filter(
      (e) => now - e.dataUpdatedAt <= CACHE_TTL_MS
    );
    // Sort by recency and cap entries
    fresh.sort((a, b) => b.dataUpdatedAt - a.dataUpdatedAt);
    const limited = fresh.slice(0, CACHE_MAX_ENTRIES);

    // Rehydrate to object shape for storage
    const payload = limited.reduce(
      (obj, e) => {
        (obj as Record<string, unknown>)[e.key] = {
          data: e.data,
          dataUpdatedAt: e.dataUpdatedAt,
        };
        return obj;
      },
      {} as Record<string, unknown>
    );

    await AsyncStorage.setItem('QUERY_CACHE', JSON.stringify(payload));
  } catch (error) {
    logger.error('Failed to persist query cache:', error);
  }
};

export const restoreQueryClient = async () => {
  const generation = cacheGeneration;
  try {
    const cachedData = await AsyncStorage.getItem('QUERY_CACHE');
    if (generation !== cacheGeneration) return;
    if (cachedData) {
      const parsedData = JSON.parse(cachedData) as Record<
        string,
        { data: unknown; dataUpdatedAt: number }
      >;

      const stored = Object.entries(parsedData);
      const entries = stored
        .map(([key, value]) => ({ ...value, key: JSON.parse(key) as unknown }))
        .filter((e) => isPublicList(e.key))
        .filter((e) => Date.now() - e.dataUpdatedAt <= CACHE_TTL_MS)
        .sort((a, b) => b.dataUpdatedAt - a.dataUpdatedAt)
        .slice(0, CACHE_MAX_ENTRIES);

      for (const { key, data, dataUpdatedAt } of entries) {
        if (!isPublicList(key)) continue;
        const current = queryClient.getQueryState(key);
        if (current && current.dataUpdatedAt >= dataUpdatedAt) continue;
        queryClient.setQueryData(key, data, { updatedAt: dataUpdatedAt });
      }
      // Purge private entries from previous versions on the first launch.
      if (stored.length !== entries.length)
        await AsyncStorage.removeItem('QUERY_CACHE');
    }
  } catch (error) {
    logger.error('Failed to restore query cache:', error);
  }
};

// Query keys factory for consistent key management
export const queryKeys = {
  // User-related queries
  user: {
    profile: (userId: string) => ['user', 'profile', userId] as const,
    stats: (userId: string) => ['user', 'stats', userId] as const,
    preferences: (userId: string) => ['user', 'preferences', userId] as const,
  },

  // Job-related queries
  jobs: {
    all: ['jobs'] as const,
    lists: () => ['jobs', 'list'] as const,
    list: (filters: string) => ['jobs', 'list', filters] as const,
    details: (jobId: string) => ['jobs', 'detail', jobId] as const,
    bids: (jobId: string) => ['jobs', 'bids', jobId] as const,
  },

  // Contractor-related queries
  contractors: {
    all: ['contractors'] as const,
    lists: () => ['contractors', 'list'] as const,
    list: (filters: string) => ['contractors', 'list', filters] as const,
    details: (contractorId: string) =>
      ['contractors', 'detail', contractorId] as const,
    reviews: (contractorId: string) =>
      ['contractors', 'reviews', contractorId] as const,
  },

  // Message-related queries
  messages: {
    all: ['messages'] as const,
    conversations: () => ['messages', 'conversations'] as const,
    conversation: (jobId: string) =>
      ['messages', 'conversation', jobId] as const,
    thread: (threadId: string) => ['messages', 'thread', threadId] as const,
  },

  // Social feed queries
  feed: {
    all: ['feed'] as const,
    posts: (filters?: string) => ['feed', 'posts', filters] as const,
    post: (postId: string) => ['feed', 'post', postId] as const,
    likes: (postId: string) => ['feed', 'likes', postId] as const,
    comments: (postId: string) => ['feed', 'comments', postId] as const,
  },

  // Search queries
  search: {
    all: ['search'] as const,
    contractors: (query: string, filters?: string) =>
      ['search', 'contractors', query, filters] as const,
    jobs: (query: string, filters?: string) =>
      ['search', 'jobs', query, filters] as const,
    services: (query: string) => ['search', 'services', query] as const,
  },
} as const;
