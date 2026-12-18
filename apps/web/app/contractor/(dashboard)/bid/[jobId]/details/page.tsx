import { resignJobStorageUrls } from '@/lib/api/job-storage';
import type { Metadata } from 'next';
import { getCurrentUserFromCookies } from '@/lib/auth';
import {
  isMarketplaceContractor,
  marketplaceArea,
} from '@/lib/services/jobs/marketplace-privacy';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { redirect, notFound } from 'next/navigation';
import {
  canViewBidJob,
  publicJobInstructions,
} from '@/lib/contractor/bid-details';
import { JobDetailsClient } from '@/app/contractor/(dashboard)/jobs/[id]/components/JobDetailsClient';
import { logger } from '@mintenance/shared';

export const metadata: Metadata = {
  title: 'Bid Details | Mintenance',
  description:
    'View job details and your bid information for this maintenance job on Mintenance.',
};

export default async function ContractorJobDetailsPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  const resolvedParams = await params;
  const user = await getCurrentUserFromCookies();

  if (!user || user.role !== 'contractor') {
    redirect('/login');
  }

  // Fetch job details
  const { data: job, error } = await serverSupabase
    .from('jobs')
    .select(
      `
      id, title, description, budget, show_budget_to_contractors, status, category, created_at,
      homeowner_id, contractor_id, archived_at, requirements, photos, postcode, urgency,
      homeowner:homeowner_id (
        id,
        first_name,
        profile_image_url,
        created_at
      )
    `
    )
    .eq('id', resolvedParams.jobId)
    .single();

  if (error || !job) {
    logger.error('Error fetching job:', error, { service: 'app' });
    return (
      <div className='p-8 text-center'>
        <h1 className='text-2xl font-bold text-gray-900 mb-4'>Job Not Found</h1>
        <p className='text-gray-600'>
          The job you're looking for doesn't exist or has been removed.
        </p>
      </div>
    );
  }

  // Check if contractor has already bid on this job
  if (job.contractor_id === user.id) redirect(`/contractor/jobs/${job.id}`);

  const { data: existingBid, error: bidError } = await serverSupabase
    .from('bids')
    .select('id, amount, status')
    .eq('job_id', resolvedParams.jobId)
    .eq('contractor_id', user.id)
    .maybeSingle();

  if (bidError) throw new Error('Unable to verify bid access');
  if (!canViewBidJob(job, Boolean(existingBid))) notFound();
  const verified = await isMarketplaceContractor(user.id);
  if (!existingBid && !verified) notFound();

  const open =
    !job.archived_at && !job.contractor_id && job.status === 'posted';
  const { data: attachments } =
    open && verified
      ? await serverSupabase
          .from('job_attachments')
          .select('file_url')
          .eq('job_id', job.id)
          .eq('file_type', 'image')
          .order('uploaded_at', { ascending: true })
      : { data: [] };
  const urls = [
    ...(attachments ?? []).map((item) => item.file_url),
    ...(Array.isArray(job.photos) ? job.photos : []),
  ].filter((url): url is string => typeof url === 'string' && !!url);
  const photos = await resignJobStorageUrls([...new Set(urls)], user.id);
  return (
    <JobDetailsClient
      job={{
        id: job.id,
        title: job.title,
        description: job.description,
        category: job.category,
        status: job.status,
        priority: job.urgency,
        created_at: job.created_at,
        homeowner_id: job.homeowner_id,
        area: marketplaceArea(job.postcode),
        requirements: publicJobInstructions(job.requirements),
        canBid: open && verified,
        budget: job.show_budget_to_contractors === false ? 0 : job.budget,
        photos,
      }}
      homeowner={
        (Array.isArray(job.homeowner) ? job.homeowner[0] : job.homeowner) ?? {
          id: job.homeowner_id,
          first_name: 'Homeowner',
          created_at: '',
        }
      }
      key={job.id}
      existingBid={existingBid}
    />
  );
}
