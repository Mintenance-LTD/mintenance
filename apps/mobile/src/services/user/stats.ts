import { supabase } from '../../config/supabase';
import { logger } from '../../utils/logger';
import { ContractorStats, DatabaseTodaysJobRow, ScheduledJob } from './types';

export async function getContractorStats(
  contractorId: string
): Promise<ContractorStats> {
  try {
    // Use shared query from @mintenance/data-access for consistent computation
    // (same logic as web API — eliminates mobile vs server computation divergence)
    const { fetchContractorStats } = await import('@mintenance/data-access');
    const stats = await fetchContractorStats(supabase, contractorId);

    // Estimate response time from rating (until real message tracking)
    const responseTime =
      stats.avgRating >= 4.5
        ? '< 1h'
        : stats.avgRating >= 4.0
          ? '< 2h'
          : '< 4h';

    // Map today's scheduled jobs to the mobile format
    const appointments = (stats.todaysAppointments as DatabaseTodaysJobRow[])
      .filter((job) => Number.isFinite(Date.parse(job.scheduled_start_date)))
      .sort(
        (a, b) =>
          Date.parse(a.scheduled_start_date) -
          Date.parse(b.scheduled_start_date)
      );
    const now = Date.now();
    const nextIndex = appointments.findIndex(
      (job) =>
        job.status !== 'in_progress' &&
        Date.parse(job.scheduled_start_date) >= now
    );
    const scheduledJobs: ScheduledJob[] = appointments.map((job) => ({
      startsAt: Date.parse(job.scheduled_start_date),
      time: new Date(job.scheduled_start_date).toLocaleTimeString('en-GB', {
        hour: '2-digit',
        timeZone: 'Europe/London',
        minute: '2-digit',
      }),
      client:
        `${job.homeowner?.first_name || ''} ${job.homeowner?.last_name || ''}`.trim() ||
        'Client',
      location: job.location,
      type: job.title,
      jobId: job.id,
      homeownerId: job.homeowner_id,
      status: job.status,
    }));

    return {
      activeJobs: stats.activeJobs,
      monthlyEarnings: Math.round(stats.monthlyEarnings),
      rating: stats.avgRating,
      completedJobs: stats.completedJobs,
      totalJobs: stats.activeJobs + stats.completedJobs,
      totalJobsCompleted: stats.completedJobs,
      responseTime,
      successRate: stats.successRate,
      todaysAppointments: scheduledJobs.length,
      nextAppointment: scheduledJobs[nextIndex],
      todaysJobs: scheduledJobs,
    };
  } catch (error) {
    const errorInstance =
      error instanceof Error ? error : new Error(String(error));
    logger.error('Error fetching contractor stats:', errorInstance);
    throw errorInstance;
  }
}
