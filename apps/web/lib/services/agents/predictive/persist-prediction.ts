import { logger } from '@mintenance/shared';
import { AgentLogger, buildIdempotencyKey } from '../AgentLogger';
import type { RiskInputs } from './risk-predictors';
import type { RiskType } from './outcome-learning';
import type { AgentResult, RiskPrediction } from '../types';

/** Persist one forecast per job, participant, risk and distinct daily estimate. */

export async function persistPrediction(
  _agentName: string,
  predictionHistory: Map<
    string,
    { prediction: RiskPrediction; timestamp: Date }
  >,
  jobId: string,
  riskType: RiskType,
  inputs: RiskInputs
): Promise<AgentResult> {
  const { probability, severity, reasoning, userId } = inputs;
  try {
    // Reminders belong to NoShowReminderCronService. A risk check must never
    // send messages, mark advice applied or feed predictions back as outcomes.
    const day = new Date().toISOString().slice(0, 10);
    const idempotencyKey = buildIdempotencyKey(
      'risk',
      jobId,
      userId,
      riskType,
      day,
      probability,
      severity
    );
    const predictionId = await AgentLogger.logRiskPrediction({
      jobId,
      userId,
      riskType,
      probability,
      severity,
      idempotencyKey,
      applied: false,
    });

    if (!predictionId)
      return { success: false, error: 'Unable to record prediction' };
    if (!predictionHistory.has(predictionId)) {
      predictionHistory.set(predictionId, {
        prediction: {
          id: predictionId,
          jobId,
          userId,
          riskType,
          probability,
          severity,
          idempotencyKey,
          applied: false,
        },
        timestamp: new Date(),
      });
    }

    const decision = {
      jobId,
      userId,
      agentName: 'predictive' as const,
      decisionType: 'risk-prediction' as const,
      idempotencyKey,
      confidence: probability,
      reasoning: `${riskType} risk: ${reasoning}`,
      metadata: {
        predictionId,
        riskType,
        severity,
      },
    };
    const decisionId = await AgentLogger.logDecision(decision);
    if (!decisionId)
      return { success: false, error: 'Unable to record decision' };
    return {
      success: true,
      decision,
      metadata: {
        predictionId,
        riskType,
        probability,
        severity,
      },
    };
  } catch (error) {
    logger.error('Error creating risk prediction', error, {
      service: 'PredictiveAgent',
      jobId,
    });
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}
