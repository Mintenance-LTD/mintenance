import React from 'react';
import {
  useQuery,
  useMutation,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useNetworkState } from './useNetworkState';
import { useAuth } from '../contexts/AuthContext';
import { OfflineManager, OfflineAction } from '../services/OfflineManager';
import { LocalDatabase } from '../services/LocalDatabase';
import { logger } from '../utils/logger';
import type { Job, User } from '@mintenance/types';

interface OfflineQueryOptions {
  queryKey: QueryKey;
  queryFn: (signal?: AbortSignal) => Promise<unknown>;
  staleTime?: number;
  gcTime?: number;
  enabled?: boolean;
  offlineFirst?: boolean; // Prefer cached data even when online
  retry?: number | boolean;
  placeholderData?: unknown;
}

interface OfflineMutationOptions<TVariables = unknown, TData = unknown> {
  mutationFn: (variables: TVariables) => Promise<TData>;
  onlineOnly?: boolean; // Fail immediately if offline
  entity: string;
  actionType: OfflineAction['type'];
  optimisticUpdate?: (variables: TVariables) => TData;
  getQueryKey?: (variables: TVariables) => QueryKey;
  retryCount?: number;
}

function isClientError(error: unknown): boolean {
  const response = error as { statusCode?: number; status?: number } | null;
  const status = response?.statusCode ?? response?.status;
  return typeof status === 'number' && status >= 400 && status < 500;
}

export const useOfflineQuery = <T = unknown>({
  queryKey,
  queryFn,
  staleTime = 5 * 60 * 1000, // 5 minutes
  gcTime = 30 * 60 * 1000, // 30 minutes for offline data
  enabled = true,
  offlineFirst = false,
  retry,
}: OfflineQueryOptions) => {
  const { isOnline, connectionQuality } = useNetworkState();
  const { user } = useAuth();

  // Calculate dynamic stale time based on network conditions
  const dynamicStaleTime = React.useMemo(() => {
    if (offlineFirst) return Infinity;
    if (connectionQuality === 'poor') return 30 * 60 * 1000; // 30 minutes on poor connection
    if (!isOnline) return Infinity; // Never stale when offline
    return staleTime;
  }, [offlineFirst, connectionQuality, isOnline, staleTime]);

  // Calculate retry configuration
  const retryConfig = React.useMemo(() => {
    return {
      retry: (failureCount: number, error: unknown) => {
        // Don't retry if offline
        if (!isOnline || retry === false) return false;

        // Don't retry on client errors (4xx)
        if (isClientError(error)) return false;

        // Limit retries on slow connections
        const configuredRetries =
          typeof retry === 'number' ? Math.max(0, retry) : 3;
        const maxRetries =
          connectionQuality === 'poor'
            ? Math.min(1, configuredRetries)
            : configuredRetries;
        return failureCount < maxRetries;
      },
      retryDelay: (attemptIndex: number) => {
        const baseDelay = connectionQuality === 'poor' ? 2000 : 1000;
        return Math.min(baseDelay * Math.pow(2, attemptIndex), 30000);
      },
    };
  }, [isOnline, connectionQuality, retry]);

  return useQuery<T>({
    queryKey,
    queryFn: async ({ signal }): Promise<T> => {
      try {
        // Try local database first if offline or offlineFirst is enabled
        if (!isOnline || offlineFirst) {
          const localData = await tryLocalQuery(queryKey, user?.id);
          if (localData !== null) {
            logger.debug('Returning local data', {
              queryKey: (queryKey as string[]).join('.'),
            });
            return localData as T;
          }
        }

        // Fallback to remote query
        if (!isOnline && !offlineFirst) {
          throw new Error('No internet connection and no local data available');
        }

        const remoteData = await queryFn(signal);

        // Persist offline data without holding the screen behind sequential disk writes.
        if (remoteData && isOnline && !signal.aborted) {
          void cacheLocalData(queryKey, remoteData).catch((error) => {
            logger.warn('Failed to cache local data:', error);
          });
        }

        return remoteData as T;
      } catch (error) {
        // React Query cancels an in-flight query when its last observer
        // unmounts. Do not turn that expected lifecycle event into a local
        // fallback read or an error log after the screen is gone.
        if (signal.aborted) throw error;

        // Enhanced error logging
        logger.error('Query failed:', error, {
          queryKey: (queryKey as string[]).join('.'),
          isOnline,
          connectionQuality,
          offlineFirst,
        });

        // An explicit refusal or deleted record must not be replaced by stale data.
        if (isOnline && !offlineFirst && !isClientError(error)) {
          const localData = await tryLocalQuery(queryKey, user?.id);
          if (localData !== null) {
            logger.info('Using local data as fallback', {
              queryKey: (queryKey as string[]).join('.'),
            });
            return localData as T;
          }
        }

        throw error;
      }
    },
    staleTime: dynamicStaleTime,
    gcTime,
    enabled,
    ...retryConfig,
    // Enhanced refetch configuration
    refetchOnWindowFocus: isOnline,
    refetchOnReconnect: true,
    // React Query's true policy refreshes stale data while keeping cached content
    // visible. Checking only for missing data left expired signed photos forever.
    refetchOnMount: isOnline,
    meta: {
      offline: true,
      networkDependency: true,
    },
  });
};

export const useOfflineMutation = <TVariables = unknown, TData = unknown>({
  mutationFn,
  onlineOnly = false,
  entity,
  actionType,
  optimisticUpdate,
  getQueryKey,
  retryCount = 3,
}: OfflineMutationOptions<TVariables, TData>) => {
  const { isOnline, connectionQuality } = useNetworkState();
  const queryClient = useQueryClient();

  const mutationConfig = React.useMemo(
    () => ({
      retry: onlineOnly ? (isOnline ? 2 : 0) : 1,
      retryDelay: connectionQuality === 'poor' ? 3000 : 1000,
    }),
    [onlineOnly, isOnline, connectionQuality]
  );

  return useMutation<TData, Error, TVariables>({
    ...mutationConfig,
    mutationFn: async (variables: TVariables) => {
      // Enhanced validation
      if (onlineOnly && !isOnline) {
        const error = new Error('This action requires an internet connection');
        logger.warn('Offline mutation blocked:', { entity, actionType });
        throw error;
      }

      // Try online execution first
      if (isOnline) {
        try {
          const result = await mutationFn(variables);
          logger.info('Mutation executed successfully', { entity, actionType });
          return result;
        } catch (error) {
          // Enhanced error handling
          logger.error('Mutation failed online:', error, {
            entity,
            actionType,
            willQueue: !onlineOnly,
          });

          // Queue for offline sync if supported
          if (!onlineOnly) {
            const actionId = await OfflineManager.queueAction({
              type: actionType,
              entity,
              data: variables,
              maxRetries: retryCount,
              // Persist a mutable copy for offline storage
              queryKey: getQueryKey?.(variables) as unknown as string[],
            });

            logger.info('Mutation queued for offline sync', {
              entity,
              actionType,
              actionId,
            });

            // Return optimistic data if available
            if (optimisticUpdate) {
              return optimisticUpdate(variables) as TData;
            }
          }

          throw error;
        }
      }

      // Handle offline execution
      const actionId = await OfflineManager.queueAction({
        type: actionType,
        entity,
        data: variables,
        maxRetries: retryCount,
        // Persist a mutable copy for offline storage
        queryKey: getQueryKey?.(variables) as unknown as string[],
      });

      logger.info('Offline mutation queued', {
        entity,
        actionType,
        actionId,
      });

      // Return optimistic data if available
      if (optimisticUpdate) {
        return optimisticUpdate(variables) as TData;
      }

      // Create a more informative error for offline actions without optimistic updates
      const error = new Error(
        `${entity} ${actionType.toLowerCase()} has been queued and will sync when connection is restored`
      );
      error.name = 'OfflineQueuedError';
      throw error;
    },
    onMutate: async (variables: TVariables) => {
      // Apply optimistic update to cache if provided
      if (optimisticUpdate && getQueryKey) {
        const queryKey = getQueryKey(variables);

        // Cancel any outgoing refetches
        await queryClient.cancelQueries({ queryKey });

        // Snapshot the previous value
        const previousData = queryClient.getQueryData(queryKey);

        // Optimistically update the cache — append to existing array if it's a CREATE
        const optimisticData = optimisticUpdate(variables);
        if (actionType === 'CREATE') {
          queryClient.setQueryData(queryKey, (old: unknown) => {
            if (Array.isArray(old)) return [...old, optimisticData];
            return [optimisticData];
          });
        } else {
          queryClient.setQueryData(queryKey, optimisticData);
        }

        return { previousData, queryKey, optimisticData };
      }
    },
    onError: (error, variables, context: unknown) => {
      // Rollback optimistic update on error
      const ctx = context as
        { previousData?: unknown; queryKey?: QueryKey } | undefined;
      if (ctx?.previousData && ctx?.queryKey) {
        queryClient.setQueryData(ctx.queryKey, ctx.previousData);
      }

      logger.error('Mutation error:', error, {
        entity,
        actionType,
        variables,
      });
    },
    onSuccess: (data, variables, context) => {
      // For CREATE actions, replace the temp optimistic entry with real data
      // instead of invalidating (which clears the cache and causes flashing)
      if (getQueryKey && actionType === 'CREATE' && data) {
        const queryKey = getQueryKey(variables);
        queryClient.setQueryData(queryKey, (old: unknown) => {
          if (Array.isArray(old)) {
            const pending = (
              context as { optimisticData?: { id?: unknown } } | undefined
            )?.optimisticData;
            const confirmedId = (data as { id?: unknown }).id;
            // Realtime may already have inserted the confirmed message. Replace
            // only this mutation's temporary row, preserving other pending sends.
            const reconciled = old.filter(
              (item: Record<string, unknown>) =>
                item?.id !== pending?.id &&
                (confirmedId == null || item?.id !== confirmedId)
            );
            return [...reconciled, data];
          }
          return old;
        });
      } else if (getQueryKey) {
        const queryKey = getQueryKey(variables);
        queryClient.invalidateQueries({ queryKey });
      }

      logger.info('Mutation succeeded', {
        entity,
        actionType,
      });
    },
  });
};

// Helper functions for local data handling
const tryLocalQuery = async (
  queryKey: QueryKey,
  accountId?: string
): Promise<unknown> => {
  if (!accountId) return null;
  try {
    await LocalDatabase.init();

    const [entity, operation, ...params] = queryKey as string[];

    switch (entity) {
      case 'jobs':
        return await handleJobsQuery(operation ?? '', params, accountId);
      case 'user':
        return params[0] === accountId
          ? await handleUserQuery(operation ?? '', params)
          : null;
      case 'messages':
        return await handleMessagesQuery(operation ?? '', params, accountId);
      default:
        return null;
    }
  } catch (error) {
    logger.warn('Local query failed:', { error, queryKey });
    return null;
  }
};

const handleJobsQuery = async (
  operation: string,
  params: string[],
  accountId: string
): Promise<unknown> => {
  switch (operation) {
    case 'list':
      if (params[0] === 'available') {
        return await LocalDatabase.getJobsByStatus('posted', accountId);
      } else if (params[0]?.startsWith('homeowner:')) {
        const homeownerId = params[0].split(':')[1] ?? '';
        if (homeownerId !== accountId) return null;
        return await LocalDatabase.getJobsByHomeowner(homeownerId);
      } else if (params[0]?.startsWith('status:')) {
        const status = params[0].split(':')[1] ?? '';
        const userId = params[0].includes('user:')
          ? params[0].split('user:')[1]
          : undefined;
        if (userId && userId !== accountId) return null;
        return await LocalDatabase.getJobsByStatus(status, accountId);
      }
      break;
    case 'detail': {
      const job = await LocalDatabase.getJob(params[0] ?? '');
      if (!job) return null;
      return [job.homeowner_id, job.payer_user_id, job.contractor_id].includes(
        accountId
      )
        ? job
        : null;
    }
    default:
      return null;
  }
  return null;
};

const handleUserQuery = async (
  operation: string,
  params: string[]
): Promise<unknown> => {
  switch (operation) {
    case 'profile':
      return await LocalDatabase.getUser(params[0] ?? '');
    default:
      return null;
  }
};

const handleMessagesQuery = async (
  operation: string,
  params: string[],
  accountId: string
): Promise<unknown> => {
  switch (operation) {
    case 'conversation': {
      const messages = await LocalDatabase.getMessagesByJob(params[0] ?? '');
      return messages.filter(
        (message) =>
          message.senderId === accountId || message.receiverId === accountId
      );
    }
    default:
      return null;
  }
};

const cacheLocalData = async (
  queryKey: QueryKey,
  data: unknown
): Promise<void> => {
  try {
    await LocalDatabase.init();

    const [entity, operation, ...params] = queryKey as string[];

    switch (entity) {
      case 'jobs':
        if (operation === 'detail' || operation === 'list') {
          await cacheJobsData(data);
        }
        break;
      case 'user':
        await cacheUserData(operation ?? '', params, data);
        break;
      case 'messages':
        if (operation === 'conversation') await cacheMessagesData(data);
        break;
    }
  } catch (error) {
    logger.error('Failed to cache local data:', error, { queryKey });
  }
};

const cacheJobsData = async (data: unknown): Promise<void> => {
  if (Array.isArray(data)) {
    for (const job of data) {
      await LocalDatabase.saveJob(job as Job, false);
    }
  } else if (data) {
    await LocalDatabase.saveJob(data as Job, false);
  }
};

const cacheUserData = async (
  operation: string,
  params: string[],
  data: unknown
): Promise<void> => {
  if (data) {
    await LocalDatabase.saveUser(data as User, false);
  }
};

const cacheMessagesData = async (data: unknown): Promise<void> => {
  if (Array.isArray(data)) {
    for (const raw of data) {
      const m = raw as Record<string, unknown>;
      // Normalize snake_case (Supabase) to camelCase (Message type)
      const senderId = (m.senderId ?? m.sender_id) as string | undefined;
      if (!senderId) continue; // skip messages without a sender
      await LocalDatabase.saveMessage(
        {
          id: m.id as string,
          jobId: (m.jobId ?? m.job_id ?? m.thread_id) as string | undefined,
          senderId,
          receiverId: (m.receiverId ?? m.receiver_id) as string | undefined,
          messageText: (m.messageText ?? m.message_text ?? m.content) as
            string | undefined,
          messageType: (m.messageType ?? m.message_type) as
            'text' | 'image' | 'file' | 'system' | undefined,
          attachmentUrl: (m.attachmentUrl ?? m.attachment_url) as
            string | undefined,
          read: Boolean(m.read),
          createdAt:
            ((m.createdAt ?? m.created_at) as string) ??
            new Date().toISOString(),
        },
        false
      );
    }
  }
};
