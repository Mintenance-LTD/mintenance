import { NextResponse } from 'next/server';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { currentJourney, TRIP_LIFETIME } from './journey';

export const GET = withApiHandler(
  { roles: ['homeowner'], csrf: false, rateLimit: { maxRequests: 30 } },
  async (_, { user }) => {
    const { data, error } = await serverSupabase
      .from('contractor_trips')
      .select(
        `
        status,job_id,contractor_id,started_at,
        job:jobs!job_id!inner(id,homeowner_id,contractor_id,status,title,latitude,longitude,
          archived_at,deleted_at,
          fixes:contractor_locations!job_id(latitude,longitude,contractor_id,job_id,
            is_active,is_sharing_location,location_timestamp,context,meeting_id,eta_minutes))
      `
      )
      .eq('status', 'en_route')
      .eq('job.homeowner_id', user.id)
      .in('job.status', ['assigned', 'in_progress'])
      .is('job.archived_at', null)
      .is('job.deleted_at', null)
      .eq('job.fixes.is_active', true)
      .eq('job.fixes.is_sharing_location', true)
      .gte('started_at', new Date(Date.now() - TRIP_LIFETIME).toISOString())
      .order('started_at', { ascending: false })
      .limit(12);
    if (error) throw error;
    return NextResponse.json(
      { journey: currentJourney(data ?? [], user.id, Date.now()) },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
);
