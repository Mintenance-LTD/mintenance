import { randomUUID } from 'expo-crypto';
import { currentLease } from '../services/offline/outboxSession';

// Scope to a mounted form. Reuse both the request ID and its generated
// fields (uploaded URLs and location fixes) after a lost response.
// A different owner, session or edited draft starts a separate request.
export function jobSubmission<T>() {
  let previous:
    | {
        key: string;
        lease: ReturnType<typeof currentLease>;
        prepared: Promise<T & { submissionId: string }>;
      }
    | undefined;
  return async (draft: unknown, prepare: () => Promise<T>) => {
    const lease = currentLease();
    const key = JSON.stringify(draft);
    if (!previous || previous.lease !== lease || previous.key !== key) {
      const submissionId = randomUUID();
      const prepared = prepare().then((data) => ({ ...data, submissionId }));
      previous = { key, lease, prepared };
      void prepared.catch(() => {
        if (previous?.prepared === prepared) previous = undefined;
      });
    }
    const result = await previous.prepared;
    if (lease !== currentLease())
      throw new Error('Your sign-in changed. Please try again.');
    return result;
  };
}
