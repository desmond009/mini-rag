import { z } from "zod";
import { NAMESPACE_RE, errorResponse } from "@/lib/api";
import { assertServerEnv, config } from "@/lib/config";
import { answer } from "@/lib/rag";

export const maxDuration = 60;

const Body = z.object({
  namespace: z.string().regex(NAMESPACE_RE, "Invalid namespace"),
  question: z.string().trim().min(2, "Question is too short").max(config.limits.maxQueryChars, "Question is too long"),
});

export async function POST(req: Request) {
  try {
    assertServerEnv();
    const { namespace, question } = Body.parse(await req.json());
    return Response.json(await answer(namespace, question));
  } catch (e) {
    return errorResponse("query", e);
  }
}
