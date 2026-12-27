import {
  ApiClient,
  RequestOptions,
} from '../../../../../packages/api-client/src/ApiClient';

class TestApiClient extends ApiClient {
  requestForTest<T>(url: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(url, options);
  }
}

const jsonResponse = (body: unknown): Response =>
  ({
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    json: jest.fn().mockResolvedValue(body),
  }) as unknown as Response;

describe('shared ApiClient request lifecycle', () => {
  const fetchMock = jest.fn() as jest.MockedFunction<typeof fetch>;

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it.each([
    [409, 'TENANCY_PERIOD_OVERLAP', 'VALIDATION'],
    [422, 'TENANCY_DATE_CHANGE_EXCLUDES_INSPECTIONS', 'VALIDATION'],
    [402, 'SUBSCRIPTION_REQUIRED', 'VALIDATION'],
    [429, 'RATE_LIMIT_EXCEEDED', 'VALIDATION'],
    [503, 'SERVICE_UNAVAILABLE', 'SERVER'],
  ] as const)(
    'retains the response body and %i status for %s',
    async (status, code, type) => {
      const body = {
        error: { code, message: 'Check the request', details: { count: 1 } },
      };
      fetchMock.mockResolvedValueOnce({
        ...jsonResponse(body),
        status,
        ok: false,
      });
      const client = new TestApiClient({ retries: 0 });
      await expect(client.post('/tenancies', {})).rejects.toMatchObject({
        code,
        type,
        statusCode: status,
        details: body,
        message: 'Check the request',
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  );

  it('keeps the existing authentication category and legacy JSON body', async () => {
    const body = { message: 'Sign in again', code: 'SESSION_TIMEOUT' };
    fetchMock.mockResolvedValueOnce({
      ...jsonResponse(body),
      status: 401,
      ok: false,
    });
    await expect(new TestApiClient().get('/account')).rejects.toMatchObject({
      type: 'AUTHENTICATION',
      statusCode: 401,
      code: 'SESSION_TIMEOUT',
      details: body,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('clears the timeout when fetch rejects', async () => {
    const setTimeoutSpy = jest.spyOn(global, 'setTimeout');
    const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');
    fetchMock.mockRejectedValueOnce(new Error('network unavailable'));
    const client = new TestApiClient({
      baseURL: 'https://api.example.test',
      timeout: 5000,
      retries: 0,
    });

    await expect(client.requestForTest('/health')).rejects.toBeDefined();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(setTimeoutSpy).toHaveBeenCalled();
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });

  it('propagates a caller abort into the request controller', async () => {
    let requestSignal: AbortSignal | undefined;
    let resolveFetch!: (response: Response) => void;
    fetchMock.mockImplementationOnce((_input, init) => {
      requestSignal = init?.signal as AbortSignal;
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
    });

    const controller = new AbortController();
    const client = new TestApiClient({
      baseURL: 'https://api.example.test',
      timeout: 5000,
      retries: 0,
    });
    const request = client.requestForTest('/health', {
      signal: controller.signal,
    });

    await Promise.resolve();
    expect(requestSignal).toBeDefined();
    expect(requestSignal).not.toBe(controller.signal);

    controller.abort();
    expect(requestSignal?.aborted).toBe(true);

    resolveFetch(jsonResponse({ status: 'ok' }));
    await expect(request).resolves.toEqual({ status: 'ok' });
  });
});
