/**
 * Central configuration. Every value can be overridden with an env var so the
 * deployed app and the eval script always share identical settings.
 */
const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);

export const config = {
  pinecone: {
    apiKey: process.env.PINECONE_API_KEY ?? "",
    index: process.env.PINECONE_INDEX ?? "mini-rag",
    cloud: process.env.PINECONE_CLOUD ?? "aws",
    region: process.env.PINECONE_REGION ?? "us-east-1",
    apiVersion: "2025-04",
  },
  embedding: {
    model: process.env.EMBED_MODEL ?? "llama-text-embed-v2",
    dimension: num(process.env.EMBED_DIMENSION, 1024),
    batchSize: 96, // Pinecone Inference max inputs per embed request
  },
  chunking: {
    chunkTokens: num(process.env.CHUNK_TOKENS, 800),
    overlapTokens: num(process.env.CHUNK_OVERLAP_TOKENS, 120), // 15%
  },
  retrieval: {
    topK: num(process.env.RETRIEVE_TOP_K, 20), // candidates fetched from the vector DB
    mmrK: num(process.env.MMR_K, 8), // diverse subset passed to the reranker
    mmrLambda: num(process.env.MMR_LAMBDA, 0.7), // 1 = pure relevance, 0 = pure diversity
  },
  rerank: {
    model: process.env.RERANK_MODEL ?? "bge-reranker-v2-m3",
    topN: num(process.env.RERANK_TOP_N, 4),
    minScore: num(process.env.RERANK_MIN_SCORE, 0.02), // below this nothing is "relevant"
  },
  llm: {
    apiKey: process.env.GROQ_API_KEY ?? "",
    baseUrl: process.env.GROQ_BASE_URL ?? "https://api.groq.com/openai/v1",
    model: process.env.LLM_MODEL ?? "openai/gpt-oss-120b",
    fallbackModel: process.env.LLM_FALLBACK_MODEL ?? "openai/gpt-oss-20b", // used on 429 (separate quota)
    maxTokens: num(process.env.LLM_MAX_TOKENS, 1500), // includes hidden reasoning tokens
    reasoningEffort: process.env.LLM_REASONING_EFFORT ?? "low",
  },
  limits: {
    maxIngestChars: num(process.env.MAX_INGEST_CHARS, 300_000),
    maxQueryChars: 1_000,
  },
  // Rough list prices (USD) used only for the on-screen cost estimate.
  pricing: {
    embedPerMTokens: 0.16,
    rerankPerRequest: 0.002,
    llmInPerMTokens: 0.59,
    llmOutPerMTokens: 0.79,
  },
} as const;

export function assertServerEnv() {
  const missing: string[] = [];
  if (!config.pinecone.apiKey) missing.push("PINECONE_API_KEY");
  if (!config.llm.apiKey) missing.push("GROQ_API_KEY");
  if (missing.length) throw new ConfigError(`Missing environment variables: ${missing.join(", ")}`);
}

export class ConfigError extends Error {}
