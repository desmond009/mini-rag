import { createHash } from "node:crypto";
import { chunkText } from "./chunker";
import { config } from "./config";
import { chat } from "./llm";
import { log, stopwatch } from "./logger";
import { mmr } from "./mmr";
import { deleteDoc, embed, query, rerank, upsert, type VectorRecord } from "./pinecone";

export const NO_ANSWER = "I couldn't find an answer to that in the provided documents.";

// ---------------- Ingest ----------------

export interface IngestInput {
  namespace: string;
  text: string;
  title: string;
  source: string;
}

export async function ingest({ namespace, text, title, source }: IngestInput) {
  const sw = stopwatch();
  // Deterministic doc id: same title + content => same ids, so re-uploading is idempotent.
  const docId = createHash("sha256").update(`${title}\n${text}`).digest("hex").slice(0, 16);

  const chunks = chunkText(text, config.chunking);
  sw.lap("chunk");
  if (!chunks.length) throw new Error("No text to index after cleaning");

  const { vectors, tokens } = await embed(
    chunks.map((c) => `${title} | ${c.section}\n${c.text}`),
    "passage",
  );
  sw.lap("embed");

  const records: VectorRecord[] = chunks.map((c, i) => ({
    id: `${docId}#${String(c.position).padStart(4, "0")}`,
    values: vectors[i],
    metadata: {
      text: c.text,
      source,
      title,
      section: c.section,
      position: c.position,
      doc_id: docId,
      tokens: c.tokens,
    },
  }));

  const removed = await deleteDoc(namespace, docId); // clear stale chunks of an older version
  await upsert(namespace, records);
  sw.lap("upsert");

  const timings = sw.done();
  const cost = (tokens / 1e6) * config.pricing.embedPerMTokens;
  log.info("ingest", { namespace, docId, chunks: chunks.length, removed, embedTokens: tokens, timings });
  return {
    docId,
    chunks: chunks.length,
    avgChunkTokens: Math.round(chunks.reduce((a, c) => a + c.tokens, 0) / chunks.length),
    usage: { embedTokens: tokens, estCostUsd: cost },
    timings,
  };
}

// ---------------- Query ----------------

export interface Source {
  n: number; // citation number shown as [n]
  id: string;
  title: string;
  source: string;
  section: string;
  position: number;
  text: string;
  vectorScore: number;
  rerankScore: number;
  cited: boolean;
}

/**
 * Some models emit look-alike citations (【1】, ［1］, 【1†L1-L2】) instead of [1], and non-breaking
 * hyphens/spaces. Normalize them so citations parse and the text is searchable.
 */
export function normalizeModelText(t: string): string {
  return t
    .replace(/[【［]\s*(\d+)(?:†[^】］]*)?\s*[】］]/g, "[$1]") // 【1】, ［1］, and gpt-oss style 【1†L1-L2】
    .replace(/[\u2010\u2011\u2012]/g, "-")
    .replace(/[\u00a0\u202f\u2009]/g, " ")
    .trim();
}

const SYSTEM_PROMPT = `You answer questions using ONLY the numbered sources provided.
Rules:
- Every factual sentence must end with one or more inline citations using plain ASCII square brackets like [1] or [2][3] (never 【】 or line ranges) that point to the sources supporting it.
- Do not use outside knowledge. Do not invent citations or numbers that are not in the sources.
- If the sources do not contain the answer, reply with exactly: NO_ANSWER
- If the sources only partly answer the question, answer what you can and say clearly what is missing.
- Be concise: at most 2 short paragraphs or a short bullet list.`;

export async function answer(namespace: string, question: string) {
  const sw = stopwatch();
  const { retrieval, rerank: rr, pricing } = config;

  // 1. Embed the query
  const { vectors, tokens: queryTokens } = await embed([question], "query");
  const qv = vectors[0];
  sw.lap("embed");

  // 2. Top-k dense retrieval
  const matches = await query(namespace, qv, retrieval.topK);
  sw.lap("retrieve");

  const base = {
    usage: { embedTokens: queryTokens, rerankUnits: 0, promptTokens: 0, completionTokens: 0, estCostUsd: 0 },
    retrieved: matches.length,
  };
  if (!matches.length) {
    return { ...base, answer: NO_ANSWER, noAnswer: true, reason: "empty_index", sources: [] as Source[], timings: sw.done() };
  }

  // 3. MMR for diversity among the candidates
  const picked = mmr(qv, matches.map((m) => m.values), retrieval.mmrK, retrieval.mmrLambda).map((i) => matches[i]);
  sw.lap("mmr");

  // 4. Rerank with a cross-encoder
  // The reranker sees the same heading context the embedding saw. Without it, tables of
  // identifiers (e.g. a list of collection names) score near zero even when correct.
  const { results, units } = await rerank(
    question,
    picked.map((m) => `${m.metadata.title} › ${m.metadata.section}\n${m.metadata.text}`),
    rr.topN,
  );
  sw.lap("rerank");
  base.usage.rerankUnits = units;

  // Abstain (without calling the LLM) only when even the best passage is below the floor.
  // Otherwise keep the passages above the floor, and always at least the top 2: absolute
  // reranker scores are poorly calibrated across content types, and the LLM can still abstain.
  const best = results[0]?.score ?? 0;
  const relevant = best < rr.minScore ? [] : results.filter((r, i) => i < 2 || r.score >= rr.minScore);
  const sources: Source[] = relevant.map((r, i) => {
    const m = picked[r.index];
    return {
      n: i + 1,
      id: m.id,
      title: m.metadata.title,
      source: m.metadata.source,
      section: m.metadata.section,
      position: m.metadata.position,
      text: m.metadata.text,
      vectorScore: m.score,
      rerankScore: r.score,
      cited: false,
    };
  });

  const embedCost = (queryTokens / 1e6) * pricing.embedPerMTokens;
  const rerankCost = units * pricing.rerankPerRequest;
  if (!sources.length) {
    base.usage.estCostUsd = embedCost + rerankCost;
    return { ...base, answer: NO_ANSWER, noAnswer: true, reason: "low_relevance", sources, timings: sw.done() };
  }

  // 5. Grounded generation
  const context = sources
    .map((s) => `[${s.n}] (title: ${s.title}; section: ${s.section})\n${s.text}`)
    .join("\n\n");
  const llm = await chat(SYSTEM_PROMPT, `Sources:\n${context}\n\nQuestion: ${question}`);
  sw.lap("llm");

  base.usage.promptTokens = llm.promptTokens;
  base.usage.completionTokens = llm.completionTokens;
  base.usage.estCostUsd =
    embedCost +
    rerankCost +
    (llm.promptTokens / 1e6) * pricing.llmInPerMTokens +
    (llm.completionTokens / 1e6) * pricing.llmOutPerMTokens;

  const raw = normalizeModelText(llm.text);
  const noAnswer = !raw || /^NO_ANSWER\.?$/i.test(raw.trim());
  // Strip citations that point at sources that don't exist, then mark which sources were used.
  const text = noAnswer ? NO_ANSWER : raw.replace(/\[(\d+)\]/g, (m, d) => (Number(d) >= 1 && Number(d) <= sources.length ? m : ""));
  for (const match of text.matchAll(/\[(\d+)\]/g)) sources[Number(match[1]) - 1].cited = true;

  const timings = sw.done();
  log.info("query", { namespace, retrieved: matches.length, reranked: sources.length, noAnswer, timings, usage: base.usage });
  return { ...base, model: llm.model, answer: text, noAnswer, reason: noAnswer ? "llm_no_answer" : null, sources, timings };
}
