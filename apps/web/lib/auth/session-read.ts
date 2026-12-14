/** Distinguish an unavailable identity check from an invalid credential. */
export class SessionUnavailableError extends Error {
  constructor() {
    super('Could not check your session. Please try again.');
    this.name = 'SessionUnavailableError';
  }
}

function transientStatus(error: unknown, status?: number) {
  if (!error || typeof error !== 'object') return false;
  const detail = error as { status?: number; name?: string; message?: string };
  const code = status ?? detail.status;
  if (code !== undefined) {
    return code === 0 || code === 408 || code === 429 || code >= 500;
  }
  // PostgREST can wrap fetch exceptions as a message instead of throwing.
  return (
    ['AbortError', 'TimeoutError', 'AuthRetryableFetchError'].includes(
      detail.name ?? ''
    ) ||
    /^(AbortError:|TimeoutError:|(?:TypeError: )?(?:fetch failed|failed to fetch)\b)/i.test(
      detail.message ?? ''
    )
  );
}

/** Only for idempotent identity/profile reads. Never reuse a prior successful identity. */
export async function readSessionDependency<
  T extends { error: unknown; status?: number },
>(read: () => PromiseLike<T>): Promise<T> {
  const start = Date.now();
  for (let attempt = 0; ; attempt++) {
    let status: number | undefined;
    try {
      const result = await read();
      if (!transientStatus(result.error, result.status)) return result;
      status = result.status ?? (result.error as { status?: number }).status;
    } catch (error) {
      if (!transientStatus(error)) throw error;
      status = (error as { status?: number }).status;
    }

    // Avoid doubling a slow provider timeout or retrying a throttled request.
    if (attempt || status === 429 || Date.now() - start >= 2000) {
      throw new SessionUnavailableError();
    }
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
}
