"use client";

import { useEffect, useRef, useState } from "react";
import { SAMPLE_QUESTIONS, SAMPLE_TITLE } from "@/lib/sample";

interface Source {
  n: number;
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

interface QueryResult {
  answer: string;
  noAnswer: boolean;
  reason: string | null;
  model?: string;
  retrieved: number;
  sources: Source[];
  timings: Record<string, number>;
  usage: { embedTokens: number; rerankUnits: number; promptTokens: number; completionTokens: number; estCostUsd: number };
}

interface IngestResult {
  docId: string;
  chunks: number;
  avgChunkTokens: number;
  timings: Record<string, number>;
  usage: { embedTokens: number; estCostUsd: number };
}

interface IndexedDoc extends IngestResult {
  title: string;
}

const NS_KEY = "mini-rag-namespace";

function newNamespace() {
  return `s-${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
}

function loadNamespace(): string {
  try {
    const saved = localStorage.getItem(NS_KEY);
    if (saved) return saved;
    const ns = newNamespace();
    localStorage.setItem(NS_KEY, ns);
    return ns;
  } catch {
    return newNamespace();
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms} ms`);
const fmtUsd = (n: number) => (n < 0.0001 ? "< $0.0001" : `$${n.toFixed(4)}`);

export default function Home() {
  const [namespace, setNamespace] = useState("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [docs, setDocs] = useState<IndexedDoc[]>([]);
  const [ingesting, setIngesting] = useState(false);
  const [ingestError, setIngestError] = useState("");

  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [queryError, setQueryError] = useState("");
  const [result, setResult] = useState<QueryResult | null>(null);
  const [clientMs, setClientMs] = useState(0);
  const [highlight, setHighlight] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after mount
  useEffect(() => setNamespace(loadNamespace()), []);

  async function loadSample() {
    const res = await fetch("/sample-doc.md");
    setText(await res.text());
    setTitle(SAMPLE_TITLE);
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_000_000) {
      setIngestError("File is too large (max 1 MB of text).");
      return;
    }
    setText(await file.text());
    setTitle(file.name.replace(/\.(txt|md|markdown)$/i, ""));
    e.target.value = "";
  }

  async function onIngest() {
    setIngestError("");
    setIngesting(true);
    try {
      const r = await postJson<IngestResult>("/api/ingest", {
        namespace,
        title: title || "Untitled document",
        source: title ? `${title}` : "pasted-text",
        text,
      });
      setDocs((d) => [...d.filter((x) => x.docId !== r.docId), { ...r, title: title || "Untitled document" }]);
      setText("");
      setTitle("");
    } catch (e) {
      setIngestError((e as Error).message);
    } finally {
      setIngesting(false);
    }
  }

  async function onAsk(q = question) {
    if (!q.trim()) return;
    setQuestion(q);
    setQueryError("");
    setAsking(true);
    setResult(null);
    const t0 = performance.now();
    try {
      const r = await postJson<QueryResult>("/api/query", { namespace, question: q });
      setResult(r);
    } catch (e) {
      setQueryError((e as Error).message);
    } finally {
      setClientMs(Math.round(performance.now() - t0));
      setAsking(false);
    }
  }

  async function onReset() {
    if (!confirm("Delete all documents indexed in this session?")) return;
    try {
      await postJson("/api/reset", { namespace });
      setDocs([]);
      setResult(null);
    } catch (e) {
      setIngestError((e as Error).message);
    }
  }

  function focusSource(n: number) {
    setHighlight(n);
    document.getElementById(`source-${n}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Mini RAG</h1>
          <p className="text-sm text-muted">
            Paste or upload text, then ask questions. Answers are grounded in your text with numbered citations.
          </p>
        </div>
        <p className="font-mono text-xs text-muted" title="Your documents live in this Pinecone namespace">
          session: {namespace || "…"}
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[2fr_3fr]">
        {/* ---------- Ingest panel ---------- */}
        <section className="card flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-medium">1. Add a document</h2>
            <div className="flex gap-2">
              <button className="btn-ghost" onClick={loadSample} type="button">
                Load sample
              </button>
              <button className="btn-ghost" onClick={() => fileRef.current?.click()} type="button">
                Upload .txt / .md
              </button>
              <input ref={fileRef} type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" hidden onChange={onFile} />
            </div>
          </div>
          <input
            className="input"
            placeholder="Title (used in citations)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
          />
          <textarea
            className="input min-h-56 font-mono text-xs leading-relaxed"
            placeholder="Paste text here. Markdown headings (#) become section names in the citations."
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="flex items-center justify-between text-xs text-muted">
            <span>{text.length.toLocaleString()} characters</span>
            <button className="btn" disabled={ingesting || text.trim().length < 20 || !namespace} onClick={onIngest}>
              {ingesting ? "Indexing…" : "Index document"}
            </button>
          </div>
          {ingestError && <p className="error">{ingestError}</p>}

          {docs.length > 0 && (
            <div className="mt-2 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium">Indexed this session</h3>
                <button className="text-xs text-muted underline hover:text-fg" onClick={onReset}>
                  Clear all
                </button>
              </div>
              {docs.map((d) => (
                <div key={d.docId} className="rounded-md border border-line px-3 py-2 text-xs">
                  <div className="font-medium">{d.title}</div>
                  <div className="text-muted">
                    {d.chunks} chunks · ~{d.avgChunkTokens} tokens/chunk · {d.usage.embedTokens.toLocaleString()} embed tokens ·{" "}
                    {fmtMs(d.timings.total)} · {fmtUsd(d.usage.estCostUsd)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ---------- Query panel ---------- */}
        <section className="card flex flex-col gap-3">
          <h2 className="font-medium">2. Ask a question</h2>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              onAsk();
            }}
          >
            <input
              className="input flex-1"
              placeholder="e.g. What does the warranty cover?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={1000}
            />
            <button className="btn" disabled={asking || question.trim().length < 2 || !namespace}>
              {asking ? "Thinking…" : "Ask"}
            </button>
          </form>
          {docs.some((d) => d.title === SAMPLE_TITLE) && (
            <div className="flex flex-wrap gap-2">
              {SAMPLE_QUESTIONS.map((q) => (
                <button key={q} className="chip" onClick={() => onAsk(q)} disabled={asking}>
                  {q}
                </button>
              ))}
            </div>
          )}
          {queryError && <p className="error">{queryError}</p>}

          {asking && <p className="animate-pulse text-sm text-muted">Embedding → retrieving → MMR → reranking → generating…</p>}

          {result && (
            <div className="flex flex-col gap-4">
              <div className={`rounded-md border p-4 text-sm leading-relaxed ${result.noAnswer ? "border-warn bg-warn-bg" : "border-line"}`}>
                <div className="whitespace-pre-wrap">
                  {result.answer.split(/(\[\d+\])/g).map((part, i) => {
                    const m = part.match(/^\[(\d+)\]$/);
                    if (!m)
                      return (
                        <span key={i}>
                          {part.split(/(\*\*[^*]+\*\*)/g).map((seg, j) =>
                            /^\*\*[^*]+\*\*$/.test(seg) ? <strong key={j}>{seg.slice(2, -2)}</strong> : seg,
                          )}
                        </span>
                      );
                    const n = Number(m[1]);
                    return (
                      <button key={i} className="cite" onClick={() => focusSource(n)} title={`Show source ${n}`}>
                        {n}
                      </button>
                    );
                  })}
                </div>
                {result.noAnswer && result.reason === "empty_index" && (
                  <p className="mt-2 text-xs text-muted">No documents are indexed in this session yet. Add one on the left.</p>
                )}
              </div>

              <Metrics result={result} clientMs={clientMs} />

              {result.sources.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-medium">Sources (after reranking)</h3>
                  {result.sources.map((s) => (
                    <div
                      key={s.id}
                      id={`source-${s.n}`}
                      className={`rounded-md border p-3 text-xs transition-colors ${
                        highlight === s.n ? "border-accent bg-accent-bg" : "border-line"
                      } ${s.cited ? "" : "opacity-70"}`}
                    >
                      <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="cite cursor-default">{s.n}</span>
                        <span className="font-medium">{s.title}</span>
                        <span className="text-muted">
                          § {s.section} · chunk #{s.position}
                        </span>
                        <span className="ml-auto font-mono text-muted">
                          rerank {s.rerankScore.toFixed(3)} · cosine {s.vectorScore.toFixed(3)}
                          {!s.cited && " · not cited"}
                        </span>
                      </div>
                      <p className="line-clamp-6 whitespace-pre-wrap text-muted">{s.text}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <footer className="text-xs text-muted">
        Pinecone serverless (llama-text-embed-v2, 1024-d) → top-20 → MMR (λ=0.7, 8) → bge-reranker-v2-m3 (top 4) → Groq
        gpt-oss-120b. Your documents are isolated in a per-browser namespace.
      </footer>
    </div>
  );
}

function Metrics({ result, clientMs }: { result: QueryResult; clientMs: number }) {
  const t = result.timings;
  const u = result.usage;
  const stages = ["embed", "retrieve", "mmr", "rerank", "llm"].filter((k) => k in t);
  return (
    <div className="grid grid-cols-2 gap-3 rounded-md bg-subtle p-3 text-xs sm:grid-cols-4">
      <Stat label="Round trip" value={fmtMs(clientMs)} />
      <Stat label="Server total" value={fmtMs(t.total)} />
      <Stat label="Tokens (LLM in / out)" value={`${u.promptTokens} / ${u.completionTokens}`} />
      <Stat label="Est. cost" value={fmtUsd(u.estCostUsd)} />
      <div className="col-span-full font-mono text-muted">
        {stages.map((k) => `${k} ${fmtMs(t[k])}`).join(" · ")} · retrieved {result.retrieved} · query embed {u.embedTokens} tok ·
        rerank units {u.rerankUnits}
        {result.model && ` · model ${result.model}`}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-muted">{label}</div>
      <div className="text-sm font-medium tabular-nums">{value}</div>
    </div>
  );
}
