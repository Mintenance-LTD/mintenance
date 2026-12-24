import { z } from 'zod';

export const safetyReasons = {
  harassment: 'Harassment or threats',
  unsafe: 'Unsafe or illegal content',
  fake: 'Fake or misleading review',
  incentive: 'Undisclosed incentive',
  other: 'Another concern',
} as const;
const details = z.string().trim().min(5).max(1500);
export const safetyActionSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('block'),
      jobId: z.string().uuid(),
      peerId: z.string().uuid(),
      blocked: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal('report'),
      kind: z.enum(['message', 'review', 'reply']),
      subjectId: z.string().uuid(),
      reason: z.enum(['harassment', 'unsafe', 'fake', 'incentive', 'other']),
      details,
    })
    .strict(),
  z
    .object({
      action: z.literal('appeal'),
      reportId: z.string().uuid(),
      details,
    })
    .strict(),
]);
export type SafetyAction = z.infer<typeof safetyActionSchema>;
export type SafetyKind = Extract<SafetyAction, { action: 'report' }>['kind'];
export const safetyHistorySchema = z.object({
  reports: z.array(
    z
      .object({
        id: z.string().uuid(),
        kind: z.enum(['message', 'review', 'reply']),
        date: z.string(),
        decision: z.enum(['retained', 'removed']),
        appeal: z.enum(['pending', 'upheld', 'reversed']).nullable(),
        canAppeal: z.boolean(),
      })
      .strict()
  ),
});
export type SafetyHistory = z.infer<typeof safetyHistorySchema>;
