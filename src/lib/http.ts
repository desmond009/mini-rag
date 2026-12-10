/** Error raised when an upstream provider (Pinecone, Groq) fails. */
export class UpstreamError extends Error {
  constructor(
    public provider: string,
    public status: number,
    message: string,
  ) {
    super(`${provider} ${status}: ${message}`);
  }
}

/** fetch + JSON with a timeout and one retry on 429/5xx. */
export async function fetchJson<T>(
  provider: string,
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 30_000, ...rest } = init;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs) });
    if (res.ok) {
      const text = await res.text();
      return (text ? JSON.parse(text) : {}) as T;
    }
    const body = (await res.text()).slice(0, 500);
    if (attempt === 0 && (res.status === 429 || res.status >= 500)) {
      await new Promise((r) => setTimeout(r, 1000));
      continue;
    }
    throw new UpstreamError(provider, res.status, body);
  }
}
