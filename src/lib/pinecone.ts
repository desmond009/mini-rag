/**
 * Thin Pinecone REST client: vector index (serverless) + Inference API
 * (hosted embeddings and hosted BGE reranker). Plain fetch keeps every request
 * visible and avoids SDK version churn.
 */
import { config } from "./config";
import { fetchJson, UpstreamError } from "./http";
import { log } from "./logger";

const CONTROL = "https://api.pinecone.io";

function headers() {
  return {
    "Api-Key": config.pinecone.apiKey,
    "Content-Type": "application/json",
    "X-Pinecone-API-Version": config.pinecone.apiVersion,
  };
}

// ---------- Index management ----------

let hostCache: string | null = null;

interface IndexDescription {
  host: string;
  dimension: number;
  status: { ready: boolean };
}

/** Returns the data-plane host for the index, creating the index on first use. */
export async function indexHost(): Promise<string> {
  if (hostCache) return hostCache;
  const { index, cloud, region } = config.pinecone;
  let desc: IndexDescription;
  try {
    desc = await fetchJson<IndexDescription>("pinecone", `${CONTROL}/indexes/${index}`, { headers: headers() });
  } catch (e) {
    if (!(e instanceof UpstreamError && e.status === 404)) throw e;
    log.info("pinecone.create_index", { index, dimension: config.embedding.dimension });
    await fetchJson("pinecone", `${CONTROL}/indexes`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        name: index,
        dimension: config.embedding.dimension,
        metric: "cosine",
        spec: { serverless: { cloud, region } },
        deletion_protection: "disabled",
      }),
    });
    desc = await waitReady(index);
  }
  if (desc.dimension !== config.embedding.dimension) {
    throw new Error(`Index "${index}" has dimension ${desc.dimension}, expected ${config.embedding.dimension}`);
  }
  if (!desc.status.ready) desc = await waitReady(index);
  hostCache = `https://${desc.host}`;
  return hostCache;
}

async function waitReady(index: string): Promise<IndexDescription> {
  for (let i = 0; i < 60; i++) {
    const d = await fetchJson<IndexDescription>("pinecone", `${CONTROL}/indexes/${index}`, { headers: headers() });
    if (d.status?.ready && d.host) return d;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`Index ${index} did not become ready in time`);
}

// ---------- Inference: embeddings ----------

interface EmbedResponse {
  data: { values: number[] }[];
  usage: { total_tokens: number };
}

export async function embed(
  texts: string[],
  inputType: "passage" | "query",
): Promise<{ vectors: number[][]; tokens: number }> {
  const vectors: number[][] = [];
  let tokens = 0;
  for (let i = 0; i < texts.length; i += config.embedding.batchSize) {
    const batch = texts.slice(i, i + config.embedding.batchSize);
    const res = await fetchJson<EmbedResponse>("pinecone-embed", `${CONTROL}/embed`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        model: config.embedding.model,
        parameters: { input_type: inputType, truncate: "END", dimension: config.embedding.dimension },
        inputs: batch.map((text) => ({ text })),
      }),
    });
    vectors.push(...res.data.map((d) => d.values));
    tokens += res.usage?.total_tokens ?? 0;
  }
  return { vectors, tokens };
}

// ---------- Inference: reranker ----------

interface RerankResponse {
  data: { index: number; score: number }[];
  usage: { rerank_units: number };
}

export async function rerank(query: string, documents: string[], topN: number) {
  if (!documents.length) return { results: [] as { index: number; score: number }[], units: 0 };
  const res = await fetchJson<RerankResponse>("pinecone-rerank", `${CONTROL}/rerank`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      model: config.rerank.model,
      query,
      documents: documents.map((text) => ({ text })),
      top_n: Math.min(topN, documents.length),
      return_documents: false,
      parameters: { truncate: "END" },
    }),
  });
  return { results: res.data, units: res.usage?.rerank_units ?? 1 };
}

// ---------- Data plane ----------

export interface ChunkMetadata {
  [key: string]: string | number;
  text: string;
  source: string;
  title: string;
  section: string;
  position: number;
  doc_id: string;
  tokens: number;
}

export interface VectorRecord {
  id: string;
  values: number[];
  metadata: ChunkMetadata;
}

export async function upsert(namespace: string, records: VectorRecord[]) {
  const host = await indexHost();
  for (let i = 0; i < records.length; i += 100) {
    await fetchJson("pinecone", `${host}/vectors/upsert`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ namespace, vectors: records.slice(i, i + 100) }),
    });
  }
}

export interface Match {
  id: string;
  score: number;
  values: number[];
  metadata: ChunkMetadata;
}

export async function query(namespace: string, vector: number[], topK: number): Promise<Match[]> {
  const host = await indexHost();
  const res = await fetchJson<{ matches?: Match[] }>("pinecone", `${host}/query`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ namespace, vector, topK, includeValues: true, includeMetadata: true }),
  });
  return res.matches ?? [];
}

/** Deletes vectors of one document (by id prefix) so a re-ingest never leaves stale chunks. */
export async function deleteDoc(namespace: string, docId: string) {
  const host = await indexHost();
  const ids: string[] = [];
  let token: string | undefined;
  do {
    const url = new URL(`${host}/vectors/list`);
    url.searchParams.set("namespace", namespace);
    url.searchParams.set("prefix", `${docId}#`);
    if (token) url.searchParams.set("paginationToken", token);
    const res = await fetchJson<{ vectors?: { id: string }[]; pagination?: { next?: string } }>("pinecone", url.toString(), {
      headers: headers(),
    });
    ids.push(...(res.vectors ?? []).map((v) => v.id));
    token = res.pagination?.next;
  } while (token);
  for (let i = 0; i < ids.length; i += 1000) {
    await fetchJson("pinecone", `${host}/vectors/delete`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ namespace, ids: ids.slice(i, i + 1000) }),
    });
  }
  return ids.length;
}

export async function deleteNamespace(namespace: string) {
  const host = await indexHost();
  try {
    await fetchJson("pinecone", `${host}/vectors/delete`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ namespace, deleteAll: true }),
    });
  } catch (e) {
    // deleting an empty / unknown namespace returns 404: treat as success
    if (!(e instanceof UpstreamError && e.status === 404)) throw e;
  }
}
