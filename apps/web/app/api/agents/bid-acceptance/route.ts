import { NextResponse } from 'next/server';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { z } from 'zod';
import { BadRequestError } from '@/lib/errors/api-error';
import { readBids } from '@/lib/services/agents/read-bids';

const requestSchema = z.object({
  action: z.enum(['evaluate', 'auto-accept', 'recommend']),
  context: z.object({
    jobId: z.string(),
    bidId: z.string().optional(),
    contractorId: z.string().optional(),
    bidAmount: z.number().optional(),
    thresholds: z
      .object({
        maxPrice: z.number().positive().optional(),
        minRating: z.number().min(0).max(5).optional(),
        requiredCertifications: z.array(z.string()).optional(),
      })
      .optional(),
  }),
});

export const POST = withApiHandler(
  { rateLimit: { maxRequests: 30 } },
  async (req, { user }) => {
    const body = await req.json().catch(() => null);
    let validatedData;
    try {
      validatedData = requestSchema.parse(body);
    } catch {
      throw new BadRequestError(
        'Invalid request data. Please check your input and try again.'
      );
    }
    const { action, context } = validatedData;

    const { data: job, error: jobError } = await serverSupabase
      .from('jobs')
      .select('homeowner_id')
      .eq('id', context.jobId)
      .single();

    if (jobError || !job) {
      return NextResponse.json({ error: 'Job not found' }, { status: 404 });
    }

    if (job.homeowner_id !== user.id) {
      return NextResponse.json(
        { error: 'Only job owner can evaluate bids' },
        { status: 403 }
      );
    }

    if (action === 'auto-accept') {
      return NextResponse.json(
        { success: false, error: 'Choose and accept the bid on the job page.' },
        { status: 409 }
      );
    }
    const result = await readBids(context.jobId, context.thresholds);
    return NextResponse.json({
      success: true,
      action,
      result,
      timestamp: new Date().toISOString(),
    });
  }
);
