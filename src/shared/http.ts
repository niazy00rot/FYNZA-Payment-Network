export class UpstreamError extends Error {
  constructor(
    readonly service: string,
    readonly status: number,
    readonly code: string,
    message: string,
    readonly payload?: unknown,
  ) {
    super(message);
    this.name = 'UpstreamError';
  }
}

export interface CallOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export async function callJson<T>(service: string, url: string, options: CallOptions = {}): Promise<T> {
  const { method = 'GET', body, headers = {}, timeoutMs = 8000 } = options;
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'network error';
    throw new UpstreamError(service, 0, 'NETWORK_ERROR', `${service} unreachable: ${reason}`);
  }

  const text = await response.text();
  let parsed: unknown = undefined;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!response.ok) {
    const payload = parsed as { code?: string; message?: string; error?: { code?: string; message?: string } } | undefined;
    const code = payload?.code ?? payload?.error?.code ?? `HTTP_${response.status}`;
    const message = payload?.message ?? payload?.error?.message ?? `${service} responded ${response.status}`;
    throw new UpstreamError(service, response.status, code, message, parsed);
  }

  return parsed as T;
}

export function internalHeaders(internalKey: string): Record<string, string> {
  return { 'x-internal-key': internalKey };
}
