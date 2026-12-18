/**
 * Agent Decision API Endpoint
 * Allows mobile to request decisions from any AI agent
 */

import { NextResponse } from 'next/server';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { PricingAgent } from '@/lib/services/agents/PricingAgent';
import { AgentOrchestrator } from '@/lib/services/agents/AgentOrchestrator';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { z } from 'zod';
import {
  BadRequestError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
} from '@/lib/errors/api-error';
import { readBids } from '@/lib/services/agents/read-bids';

const requestSchema = z.object({
  agentName: z.string(),
  context: z.object({
    userId: z.string(),
    jobId: z.string().optional(),
    contractorId: z.string().optional(),
    automationPreferences: z
      .object({
        enableAutomation: z.boolean(),
        automationLevel: z.enum(['none', 'minimal', 'moderate', 'full']),
        requireApproval: z.boolean(),
        notificationSettings: z.object({
          email: z.boolean(),
          push: z.boolean(),
          sms: z.boolean(),
        }),
      })
      .optional(),
    historicalData: z.record(z.string(), z.unknown()).optional(),
  }),
});

const JOB_SCOPED_AGENTS = new Set([
  'PredictiveAgent',
  'PricingAgent',
  'BidAcceptanceAgent',
  'SchedulingAgent',
  'DisputeResolutionAgent',
  'EscrowReleaseAgent',
  'JobStatusAgent',
]);

async function assertAgentJobAccess(
  jobId: string,
  user: { id: string; role?: string },
  contractorId?: string
): Promise<{ isHomeowner: boolean }> {
  const { data: job, error } = await serverSupabase
    .from('jobs')
    .select('homeowner_id, contractor_id')
    .eq('id', jobId)
    .maybeSingle();

  if (error) {
    // Agent execution can trigger state changes, so never continue when the
    // authorization lookup itself is unavailable.
    throw new InternalServerError('Unable to verify access to this job');
  }
  if (!job) throw new NotFoundError('Job not found');

  const isHomeowner = job.homeowner_id === user.id;
  const isAssignedContractor = job.contractor_id === user.id;
  if (!isHomeowner && !isAssignedContractor) {
    throw new ForbiddenError('You do not have access to this job');
  }

  // A contractor must not be able to select another contractor identity in
  // the agent context. Homeowners may provide a candidate contractor while
  // evaluating a bid, so that case remains allowed and is still scoped to the
  // homeowner-owned job above.
  if (user.role === 'contractor' && contractorId && contractorId !== user.id) {
    throw new ForbiddenError('You cannot act on behalf of another contractor');
  }
  return { isHomeowner };
}

// 2026-05-09: added an explicit role lock — the endpoint is mobile-
// facing and triggers AI-agent decisions on behalf of the calling
// user. Without the lock, any authenticated session (including admin
// service accounts that should never be invoking user-scoped
// automation) could enter the handler. Admins triage agents via
// /admin/* surfaces; this endpoint is for end-user automation.
export const POST = withApiHandler(
  { roles: ['homeowner', 'contractor'], rateLimit: { maxRequests: 30 } },
  async (req, { user }) => {
    let validatedData;
    try {
      validatedData = requestSchema.parse(await req.json());
    } catch {
      throw new BadRequestError(
        'Invalid request data. Please check your input and try again.'
      );
    }
    const { agentName, context } = validatedData;

    if (context.userId !== user.id) {
      throw new ForbiddenError(
        'Agent context does not match the signed-in user'
      );
    }

    if (
      !JOB_SCOPED_AGENTS.has(agentName) &&
      agentName !== 'NotificationAgent'
    ) {
      return NextResponse.json({ error: 'Unknown agent' }, { status: 400 });
    }
    if (!context.jobId) throw new BadRequestError('A job is required');
    const { isHomeowner } = await assertAgentJobAccess(
      context.jobId,
      user,
      context.contractorId
    );
    const { data: userPrefs } = await serverSupabase
      .from('automation_preferences')
      .select('*')
      .eq('user_id', user.id)
      .single();

    const automationEnabled = userPrefs?.enable_automation ?? false;
    const requiresApproval = userPrefs?.require_approval ?? true;

    if (!automationEnabled) {
      return NextResponse.json(
        { error: 'Automation is disabled for this user' },
        { status: 403 }
      );
    }

    const jobId = context.jobId;
    let decision: unknown;
    if (agentName === 'BidAcceptanceAgent') {
      if (!isHomeowner)
        throw new ForbiddenError('Only the homeowner can compare bids');
      const offers = await readBids(jobId);
      if (offers.totalBids > 0) decision = offers;
    } else if (agentName === 'PricingAgent') {
      if (user.role !== 'contractor')
        throw new ForbiddenError('Pricing guidance is for contractors');
      decision = await PricingAgent.generateRecommendation(jobId, user.id);
    } else if (
      agentName === 'SchedulingAgent' ||
      agentName === 'PredictiveAgent'
    ) {
      const results = await AgentOrchestrator.processJobLifecycle(
        jobId,
        { userId: user.id, jobId },
        agentName
      );
      if (results.some((result) => !result.success))
        throw new InternalServerError('Unable to complete this evaluation');
      if (results.length)
        decision = results.map(({ decision, metadata, message }) => ({
          type: decision?.decisionType,
          reason: decision?.reasoning,
          message,
          ...(agentName === 'SchedulingAgent'
            ? { suggestions: metadata?.suggestions }
            : {}),
        }));
    } else {
      return NextResponse.json(
        {
          success: false,
          error: 'This action requires the dedicated job workflow.',
        },
        { status: 409 }
      );
    }
    if (decision == null)
      return NextResponse.json(
        {
          success: false,
          error: 'No recommendation is available for this job.',
        },
        { status: 422 }
      );
    return NextResponse.json(
      {
        success: true,
        agentName,
        decision,
        requiresApproval,
        timestamp: new Date().toISOString(),
      },
      {
        headers: {
          'X-Request-ID': crypto.randomUUID(),
          'X-Agent': agentName,
          'X-Automation-Level': userPrefs?.automation_level || 'minimal',
        },
      }
    );
  }
);
