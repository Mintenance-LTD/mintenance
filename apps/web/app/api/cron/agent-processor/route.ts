import { withCronHandler } from '@/lib/cron-handler';
import { AgentProcessorService } from '@/lib/services/agents/AgentProcessorService';

/**
 * Cron endpoint for AI agent processing cycle.
 * Runs job status monitoring, predictive risk assessment, and weather rescheduling.
 * Runs daily at 01:00 UTC as configured in vercel.json.
 */
export const GET = withCronHandler('agent-processor', async () => {
  return await AgentProcessorService.runProcessingCycle();
});
