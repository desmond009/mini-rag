import { z } from "zod";
import { NAMESPACE_RE, errorResponse } from "@/lib/api";
import { assertServerEnv } from "@/lib/config";
import { deleteNamespace } from "@/lib/pinecone";

const Body = z.object({ namespace: z.string().regex(NAMESPACE_RE, "Invalid namespace") });

export async function POST(req: Request) {
  try {
    assertServerEnv();
    const { namespace } = Body.parse(await req.json());
    await deleteNamespace(namespace);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse("reset", e);
  }
}
