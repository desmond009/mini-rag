import { z } from "zod";
import { NAMESPACE_RE, errorResponse } from "@/lib/api";
import { assertServerEnv, config } from "@/lib/config";
import { ingest } from "@/lib/rag";

export const maxDuration = 120;

const Body = z.object({
  namespace: z.string().regex(NAMESPACE_RE, "Invalid namespace"),
  title: z.string().trim().min(1, "Title is required").max(200),
  source: z.string().trim().max(200).default("pasted-text"),
  text: z
    .string()
    .trim()
    .min(20, "Text is too short (min 20 characters)")
    .max(config.limits.maxIngestChars, `Text is too long (max ${config.limits.maxIngestChars} characters)`),
});

export async function POST(req: Request) {
  try {
    assertServerEnv();
    const body = Body.parse(await req.json());
    return Response.json(await ingest(body));
  } catch (e) {
    return errorResponse("ingest", e);
  }
}
