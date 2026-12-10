import { ZodError } from "zod";
import { ConfigError } from "./config";
import { UpstreamError } from "./http";
import { log } from "./logger";

/** Namespaces isolate each browser session's documents inside one shared index. */
export const NAMESPACE_RE = /^[a-zA-Z0-9_-]{6,64}$/;

/** Maps internal errors to safe JSON responses (never leaks keys or stack traces). */
export function errorResponse(route: string, e: unknown) {
  if (e instanceof ZodError) {
    return Response.json({ error: e.issues.map((i) => i.message).join("; ") }, { status: 400 });
  }
  if (e instanceof ConfigError) {
    log.error(`${route}.config`, { message: e.message });
    return Response.json({ error: "Server is not configured. Check the environment variables." }, { status: 500 });
  }
  if (e instanceof UpstreamError) {
    log.error(`${route}.upstream`, { provider: e.provider, status: e.status, message: e.message });
    const msg =
      e.status === 429
        ? `${e.provider} rate limit reached (free tier). Please wait a minute and try again.`
        : `Upstream provider (${e.provider}) failed. Please try again.`;
    return Response.json({ error: msg }, { status: e.status === 429 ? 429 : 502 });
  }
  log.error(`${route}.unhandled`, { message: e instanceof Error ? e.message : String(e) });
  return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}
