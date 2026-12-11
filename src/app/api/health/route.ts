import { connection } from "next/server";
import { config } from "@/lib/config";

/** Public, secret-free view of the pipeline settings. Evaluated per request, not at build time. */
export async function GET() {
  await connection();
  return Response.json({
    ok: true,
    configured: Boolean(config.pinecone.apiKey && config.llm.apiKey),
    index: config.pinecone.index,
    embedding: { model: config.embedding.model, dimension: config.embedding.dimension },
    chunking: config.chunking,
    retrieval: config.retrieval,
    rerank: { model: config.rerank.model, topN: config.rerank.topN, minScore: config.rerank.minScore },
    llm: { provider: "groq", model: config.llm.model, fallbackModel: config.llm.fallbackModel },
  });
}
