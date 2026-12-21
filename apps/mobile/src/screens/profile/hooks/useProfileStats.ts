import { useState, useEffect } from 'react';
import { JobService } from '../../../services/JobService';
import { UserService } from '../../../services/UserService';
import { Job } from '@mintenance/types';
import { logger } from '../../../utils/logger';
import { isActiveJob } from '../../../utils/jobActivity';

interface UserStats {
  totalJobs: number;
  completedJobs: number;
  activeJobs: number;
  rating: number;
  joinDate: string;
}

interface AuthUser {
  id: string;
  role: string;
  createdAt?: string;
}

const DEFAULT_STATS: UserStats = {
  totalJobs: 0,
  completedJobs: 0,
  activeJobs: 0,
  rating: 0,
  joinDate: '',
};

export function useProfileStats(user: AuthUser | null) {
  const [userStats, setUserStats] = useState<UserStats>(DEFAULT_STATS);
  const [loading, setLoading] = useState(true);

  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const account = user?.id;
  const role = user?.role;
  const createdAt = user?.createdAt;
  const [resolved, setResolved] = useState<string>();
  const key = account + ':' + role;
  useEffect(() => {
    let active = true;
    const loadStats = async () => {
      if (!account) return;

      try {
        setLoading(true);
        setFailed(false);
        const joinDate = new Date(createdAt || Date.now()).toLocaleDateString(
          'en-US',
          { year: 'numeric', month: 'long' }
        );

        if (role === 'contractor') {
          const stats = await UserService.getContractorStats(account);
          if (!active) return;
          setUserStats({
            totalJobs: stats.totalJobs || stats.totalJobsCompleted || 0,
            completedJobs: stats.completedJobs || 0,
            activeJobs: stats.activeJobs || 0,
            rating: stats.rating || 0,
            joinDate,
          });
        } else {
          const jobs: Job[] = await JobService.getJobsByHomeowner(account);
          if (!active) return;
          setUserStats({
            totalJobs: jobs.length,
            completedJobs: jobs.filter((job) => job.status === 'completed')
              .length,
            activeJobs: jobs.filter(isActiveJob).length,
            rating: 0,
            joinDate,
          });
        }
      } catch (error) {
        if (!active) return;
        setFailed(true);
        logger.error('Failed to load user stats:', error);
      } finally {
        if (active) {
          setResolved(key);
          setLoading(false);
        }
      }
    };

    loadStats();
    return () => {
      active = false;
    };
  }, [account, role, key, createdAt, attempt]);

  return {
    userStats: resolved === key && !failed ? userStats : DEFAULT_STATS,
    loading: !!account && (loading || resolved !== key),
    failed,
    retry: () => setAttempt((n) => n + 1),
  };
}
