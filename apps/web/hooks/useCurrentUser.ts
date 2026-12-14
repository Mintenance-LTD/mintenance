'use client';

import { useEffect, useState, useCallback } from 'react';
import { fetchCurrentUser } from '@/lib/auth-client';
import type { User } from '@mintenance/types';
import { logger } from '@mintenance/shared';

// Coalesce consumers mounted in the same React commit (page, menus, bell).
// Drop the reference before the next turn so no later navigation or account
// change can reuse an earlier identity, even when the read is still pending.
function startRead() {
  const controller = new AbortController();
  return {
    controller,
    result: fetchCurrentUser(controller.signal),
    readers: 0,
  };
}

let mountRead: ReturnType<typeof startRead> | undefined;
function subscribeToRead(refresh: boolean) {
  if (!refresh && !mountRead) {
    mountRead = startRead();
    queueMicrotask(() => {
      mountRead = undefined;
    });
  }
  const read = (!refresh && mountRead) || startRead();
  read.readers++;
  return {
    result: read.result,
    release() {
      if (--read.readers === 0) {
        if (mountRead === read) mountRead = undefined;
        read.controller.abort();
      }
    },
  };
}

export function useCurrentUser() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  // Expose refresh function to manually trigger refetch
  const refresh = useCallback(() => {
    setRefreshKey((prev) => prev + 1);
    setLoading(true);
  }, []);

  useEffect(() => {
    const read = subscribeToRead(refreshKey > 0);
    let mounted = true;

    const load = async () => {
      try {
        const current = await read.result;
        if (mounted) {
          setUser(current);
          setError(null);
        }
      } catch (err) {
        // Cleanup marks this read inactive before aborting it. An abort
        // while still mounted is a failed lookup, not an anonymous user.
        if (mounted) {
          logger.error('[Auth] Failed to load current user', err);
          setError('Unable to load current user');
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    load();

    return () => {
      mounted = false;
      read.release();
    };
  }, [refreshKey]); // Re-run when refreshKey changes

  return { user, loading, error, refresh };
}
