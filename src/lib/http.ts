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

/** Seconds to wait before retrying, from the Retry-After header (capped), else 1 s. */
function retryDelayMs(res: Response): number {
  const header = Number(res.headers.get("retry-after"));
  return Number.isFinite(header) && header > 0 ? Math.min(header, 8) * 1000 : 1000;
}

/** fetch + JSON with a timeout and one retry on network errors and 429/5xx (honouring Retry-After up to 8 s). */
export async function fetchJson<T>(
  provider: string,
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 30_000, ...rest } = init;
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      // network blip (ECONNRESET, DNS…): retry once, but never retry a timeout
      if (attempt === 0 && !(e instanceof DOMException && e.name === "TimeoutError")) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      throw new UpstreamError(provider, 503, e instanceof Error ? e.message : "network error");
    }
    if (res.ok) {
      const text = await res.text();
      return (text ? JSON.parse(text) : {}) as T;
    }
    const body = (await res.text()).slice(0, 500);
    if (attempt === 0 && (res.status === 429 || res.status >= 500)) {
      await new Promise((r) => setTimeout(r, retryDelayMs(res)));
      continue;
    }
    throw new UpstreamError(provider, res.status, body);
  }
}
