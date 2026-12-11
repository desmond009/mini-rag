"use client";

import { useEffect, useRef, useState } from "react";
import { AnswerView } from "@/components/AnswerView";
import {
  IconAlert,
  IconArrow,
  IconBolt,
  IconDoc,
  IconGithub,
  IconLayers,
  IconSearch,
  IconSpark,
  IconTrash,
  IconUpload,
} from "@/components/icons";
import { Pipeline } from "@/components/Pipeline";
import { SourceCard } from "@/components/SourceCard";
import { SAMPLE_QUESTIONS, SAMPLE_TITLE } from "@/lib/sample";
import { fmtMs, fmtUsd, type IndexedDoc, type IngestResult, type QueryResult } from "@/lib/types";

const NS_KEY = "mini-rag-namespace";
const REPO_URL = "https://github.com/desmond009/mini-rag";
const ACCEPT = /\.(txt|md|markdown)$/i;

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

export default function Home() {
  const [namespace, setNamespace] = useState("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [docs, setDocs] = useState<IndexedDoc[]>([]);
  const [ingesting, setIngesting] = useState(false);
  const [ingestError, setIngestError] = useState("");
  const [dragging, setDragging] = useState(false);

  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");
  const [asking, setAsking] = useState(false);
  const [queryError, setQueryError] = useState("");
  const [result, setResult] = useState<QueryResult | null>(null);
  const [clientMs, setClientMs] = useState(0);
  const [highlight, setHighlight] = useState<number | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const askRef = useRef<HTMLInputElement>(null);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after mount
  useEffect(() => setNamespace(loadNamespace()), []);

  const approxTokens = Math.round(text.length / 4);
  const hasSample = docs.some((d) => d.title === SAMPLE_TITLE);
  const pipelineStatus = asking ? "running" : queryError ? "error" : result ? "done" : "idle";

  async function loadSample() {
    setIngestError("");
    const res = await fetch("/sample-doc.md");
    setText(await res.text());
    setTitle(SAMPLE_TITLE);
  }

  async function readFile(file: File) {
    setIngestError("");
    if (!ACCEPT.test(file.name) && !file.type.startsWith("text/")) {
      setIngestError("Only .txt and .md files are supported.");
      return;
    }
    if (file.size > 1_000_000) {
      setIngestError("File is too large (max 1 MB of text).");
      return;
    }
    setText(await file.text());
    setTitle(file.name.replace(ACCEPT, ""));
  }

  async function onIngest() {
    setIngestError("");
    setIngesting(true);
    const docTitle = title.trim() || "Untitled document";
    try {
      const r = await postJson<IngestResult>("/api/ingest", { namespace, title: docTitle, source: docTitle, text });
      setDocs((d) => [{ ...r, title: docTitle }, ...d.filter((x) => x.docId !== r.docId)]);
      setText("");
      setTitle("");
      setTimeout(() => askRef.current?.focus(), 300);
    } catch (e) {
      setIngestError((e as Error).message);
    } finally {
      setIngesting(false);
    }
  }

  async function onAsk(q = question) {
    const query = q.trim();
    if (query.length < 2 || asking) return;
    setQuestion(query);
    setAsked(query);
    setQueryError("");
    setAsking(true);
    setResult(null);
    setHighlight(null);
    const t0 = performance.now();
    try {
      const r = await postJson<QueryResult>("/api/query", { namespace, question: query });
      setResult(r);
      setHistory((h) => [query, ...h.filter((x) => x !== query)].slice(0, 6));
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
      setHistory([]);
    } catch (e) {
      setIngestError((e as Error).message);
    }
  }

  function focusSource(n: number) {
    setHighlight(null);
    requestAnimationFrame(() => setHighlight(n));
    document.getElementById(`source-${n}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  return (
    <>
      <div className="aurora" aria-hidden>
        <div className="blob b1" />
        <div className="blob b2" />
        <div className="blob b3" />
        <div className="grid" />
      </div>

      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 pb-10 sm:px-6">
        {/* ---------------- Header ---------------- */}
        <header className="flex items-center justify-between py-5 animate-fade-up">
          <div className="flex items-center gap-3">
            <div className="relative flex h-9 w-9 items-center justify-center rounded-xl text-white" style={{ background: "var(--grad)" }}>
              <IconSpark width={18} height={18} />
              <span className="absolute inset-0 rounded-xl animate-glow" />
            </div>
            <div className="leading-tight">
              <div className="text-sm font-semibold tracking-tight">Mini RAG</div>
              <div className="text-[11px] text-faint">retrieve · rerank · cite</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-2 rounded-full border border-line bg-white/[0.03] px-3 py-1.5 font-mono text-[10px] text-muted sm:inline-flex" title="Your documents are isolated in this Pinecone namespace">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inset-0 rounded-full bg-emerald animate-ping-soft" />
                <span className="relative h-1.5 w-1.5 rounded-full bg-emerald" />
              </span>
              {namespace || "connecting…"}
            </span>
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="btn-ghost">
              <IconGithub width={14} height={14} /> Source
            </a>
          </div>
        </header>

        {/* ---------------- Hero ---------------- */}
        <section className="mx-auto max-w-3xl pb-10 pt-6 text-center sm:pt-10">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-line bg-white/[0.03] px-3 py-1 text-[11px] text-muted animate-fade-up" style={{ animationDelay: "60ms" }}>
            <IconBolt width={12} height={12} className="text-amber" />
            Pinecone · BGE reranker · Groq — answers in ~2 s
          </div>
          <h1 className="text-balance text-4xl font-semibold tracking-tight sm:text-6xl animate-fade-up" style={{ animationDelay: "120ms" }}>
            Ask your documents.
            <br />
            <span className="grad-text">Get answers you can verify.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-pretty text-sm leading-relaxed text-muted sm:text-base animate-fade-up" style={{ animationDelay: "200ms" }}>
            Paste or drop any text. It&apos;s chunked, embedded and stored in a vector database. Every answer is grounded in
            your text, with numbered citations back to the exact passage.
          </p>
        </section>

        {/* ---------------- Main grid ---------------- */}
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          {/* ======== Left: knowledge ======== */}
          <section className="glass p-5 animate-fade-up lg:sticky lg:top-6" style={{ animationDelay: "260ms" }}>
            <StepTitle n={1} title="Add knowledge" hint="Markdown headings become citation sections" />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) readFile(f);
              }}
              className={`relative mt-4 rounded-xl border border-dashed p-4 text-center transition-all duration-300 ${
                dragging ? "scale-[1.01] border-violet bg-violet/10" : "border-line hover:border-white/20"
              }`}
            >
              <div className={`mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-white/5 text-muted transition-all ${dragging ? "animate-float text-violet" : ""}`}>
                <IconUpload width={18} height={18} />
              </div>
              <p className="text-xs text-muted">
                Drop a <b className="text-fg">.txt</b> or <b className="text-fg">.md</b> file here, or{" "}
                <button className="font-medium text-violet underline-offset-2 hover:underline" onClick={() => fileRef.current?.click()}>
                  browse
                </button>{" "}
                ·{" "}
                <button className="font-medium text-cyan underline-offset-2 hover:underline" onClick={loadSample}>
                  load the sample
                </button>
              </p>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.md,.markdown,text/plain,text/markdown"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) readFile(f);
                  e.target.value = "";
                }}
              />
            </div>

            <div className="mt-4 space-y-3">
              <div className="grad-ring">
                <div className="inner">
                  <input className="field" placeholder="Document title (shown in citations)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
                </div>
              </div>
              <div className="grad-ring">
                <div className="inner">
                  <textarea
                    className="field min-h-52 resize-y font-mono text-xs leading-relaxed"
                    placeholder={"…or paste text here.\n\n# Section headings\nbecome the section names in citations."}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && text.trim().length >= 20) onIngest();
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="font-mono text-[11px] text-faint">
                {text.length.toLocaleString()} chars · ~{approxTokens.toLocaleString()} tokens
              </span>
              <button className={`btn-primary ${ingesting ? "loading" : ""}`} disabled={ingesting || text.trim().length < 20 || !namespace} onClick={onIngest}>
                <IconLayers width={15} height={15} />
                {ingesting ? "Chunking & embedding…" : "Index document"}
              </button>
            </div>
            <p className="mt-2 text-right text-[10px] text-faint">
              <span className="kbd">⌘</span> <span className="kbd">Enter</span> to index
            </p>

            {ingestError && <ErrorBox key={ingestError} message={ingestError} />}

            {/* indexed docs */}
            <div className="mt-6">
              <div className="mb-2 flex items-center justify-between">
                <span className="label">Indexed this session</span>
                {docs.length > 0 && (
                  <button className="btn-ghost !py-1 hover:!border-rose/40 hover:!text-rose" onClick={onReset}>
                    <IconTrash width={12} height={12} /> Clear all
                  </button>
                )}
              </div>
              {docs.length === 0 ? (
                <div className="rounded-xl border border-line bg-white/[0.015] px-4 py-5 text-center text-xs text-faint">
                  Nothing indexed yet. Try the sample to see it in action.
                </div>
              ) : (
                <ul className="space-y-2">
                  {docs.map((d) => (
                    <li key={d.docId} className="flex items-center gap-3 rounded-xl border border-line bg-white/[0.025] p-3 animate-fade-up">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet/30 to-cyan/20 text-fg">
                        <IconDoc width={16} height={16} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{d.title}</div>
                        <div className="mt-0.5 flex flex-wrap gap-x-3 font-mono text-[10px] text-muted">
                          <span>{d.chunks} chunks</span>
                          <span>~{d.avgChunkTokens} tok/chunk</span>
                          <span>{fmtMs(d.timings.total)}</span>
                          <span>{fmtUsd(d.usage.estCostUsd)}</span>
                        </div>
                      </div>
                      <span className="rounded-md bg-emerald/10 px-2 py-0.5 text-[10px] font-medium text-emerald">ready</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* ======== Right: ask ======== */}
          <section className="space-y-5 animate-fade-up" style={{ animationDelay: "340ms" }}>
            <div className="glass p-5">
              <StepTitle n={2} title="Ask a question" hint="Retrieval → MMR → rerank → grounded answer" />
              <form
                className="mt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  onAsk();
                }}
              >
                <div className="grad-ring">
                  <div className="inner flex items-center gap-2 pl-4 pr-1.5">
                    <IconSearch width={18} height={18} className="shrink-0 text-faint" />
                    <input
                      ref={askRef}
                      className="field !px-1 !py-3.5 !text-[15px]"
                      placeholder={docs.length ? "Ask anything about your documents…" : "Index a document first, then ask…"}
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      maxLength={1000}
                    />
                    <button className={`btn-primary !rounded-lg !px-4 ${asking ? "loading" : ""}`} disabled={asking || question.trim().length < 2 || !namespace}>
                      {asking ? "Thinking" : "Ask"}
                      <IconArrow width={15} height={15} />
                    </button>
                  </div>
                </div>
              </form>

              {(hasSample || history.length > 0) && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {(hasSample ? SAMPLE_QUESTIONS : [])
                    .concat(history.filter((h) => !SAMPLE_QUESTIONS.includes(h)))
                    .slice(0, 6)
                    .map((q, i) => (
                      <button key={q} className="chip animate-fade-up" style={{ animationDelay: `${i * 50}ms` }} onClick={() => onAsk(q)} disabled={asking}>
                        {q}
                      </button>
                    ))}
                </div>
              )}
            </div>

            {(pipelineStatus === "running" || pipelineStatus === "done") && <Pipeline status={pipelineStatus} timings={result?.timings} />}

            {queryError && <ErrorBox key={queryError} message={queryError} />}

            {asking && <AnswerSkeleton question={asked} />}

            {result && !asking && (
              <>
                <div className={`glass relative p-6 animate-fade-up ${result.noAnswer ? "!border-amber/30" : ""}`}>
                  {/* glow is clipped in its own layer so citation tooltips can overflow the card */}
                  <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
                    <div className="absolute -right-20 -top-20 h-48 w-48 rounded-full opacity-30 blur-3xl" style={{ background: result.noAnswer ? "var(--amber)" : "var(--grad)" }} />
                  </div>
                  <div className="relative">
                    <div className="mb-3 flex items-center gap-2">
                      <span className={`flex h-6 w-6 items-center justify-center rounded-md ${result.noAnswer ? "bg-amber/15 text-amber" : "text-white"}`} style={result.noAnswer ? undefined : { background: "var(--grad)" }}>
                        {result.noAnswer ? <IconAlert width={13} height={13} /> : <IconSpark width={13} height={13} />}
                      </span>
                      <span className="label !text-muted">{result.noAnswer ? "No grounded answer" : "Answer"}</span>
                      <span className="ml-auto truncate text-xs text-faint">“{asked}”</span>
                    </div>
                    <AnswerView text={result.answer} sources={result.sources} onCite={focusSource} />
                    {result.noAnswer && (
                      <p className="mt-3 text-xs text-muted">
                        {result.reason === "empty_index"
                          ? "Nothing is indexed in this session yet. Add a document on the left."
                          : "The retrieved passages don't contain this information, so the model declined to guess."}
                      </p>
                    )}
                  </div>
                </div>

                <Metrics result={result} clientMs={clientMs} />

                {result.sources.length > 0 && (
                  <div>
                    <div className="mb-3 flex items-baseline justify-between">
                      <span className="label">Sources after reranking</span>
                      <span className="text-[11px] text-faint">
                        {result.sources.filter((s) => s.cited).length} cited · {result.retrieved} retrieved
                      </span>
                    </div>
                    <div className="space-y-3">
                      {result.sources.map((s, i) => (
                        <SourceCard key={s.id} s={s} index={i} highlighted={highlight === s.n} />
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {!result && !asking && !queryError && <EmptyState hasDocs={docs.length > 0} />}
          </section>
        </div>

        <footer className="mt-14 flex flex-col items-center gap-2 text-center text-[11px] text-faint">
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 font-mono">
            {["llama-text-embed-v2 · 1024d", "Pinecone top-20", "MMR λ0.7", "bge-reranker-v2-m3", "Groq gpt-oss-120b"].map((t, i, a) => (
              <span key={t} className="inline-flex items-center gap-2">
                {t}
                {i < a.length - 1 && <span className="text-violet">→</span>}
              </span>
            ))}
          </div>
          <div>Documents are isolated per browser session · API keys stay on the server</div>
        </footer>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */

function StepTitle({ n, title, hint }: { n: number; title: string; hint: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-white/5 font-mono text-xs text-muted">{n}</span>
      <div>
        <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
        <p className="text-[11px] text-faint">{hint}</p>
      </div>
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-rose/30 bg-rose/10 px-3 py-2.5 text-sm text-rose animate-shake">
      <IconAlert width={16} height={16} className="mt-0.5 shrink-0" />
      {message}
    </div>
  );
}

function AnswerSkeleton({ question }: { question: string }) {
  return (
    <div className="glass p-6 animate-fade-up">
      <div className="mb-4 flex items-center gap-2">
        <span className="h-6 w-6 rounded-md animate-glow" style={{ background: "var(--grad)" }} />
        <span className="label !text-muted">Thinking</span>
        <span className="ml-auto truncate text-xs text-faint">“{question}”</span>
      </div>
      {[92, 100, 76, 54].map((w, i) => (
        <div key={i} className="relative mb-2.5 h-3 overflow-hidden rounded-full bg-white/[0.06]" style={{ width: `${w}%` }}>
          <div className="absolute inset-0 animate-[shimmer_1.6s_infinite] bg-gradient-to-r from-transparent via-white/10 to-transparent" style={{ animationDelay: `${i * 120}ms` }} />
        </div>
      ))}
    </div>
  );
}

function EmptyState({ hasDocs }: { hasDocs: boolean }) {
  const steps = [
    { icon: <IconLayers width={16} height={16} />, t: "Chunk", d: "800-token, heading-aware chunks with 15% overlap" },
    { icon: <IconSearch width={16} height={16} />, t: "Retrieve", d: "Vector search, then MMR for diversity" },
    { icon: <IconBolt width={16} height={16} />, t: "Rerank", d: "A cross-encoder picks the best passages" },
    { icon: <IconSpark width={16} height={16} />, t: "Answer", d: "The LLM answers only from sources, with [n] citations" },
  ];
  return (
    <div className="glass p-6 text-center">
      <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl text-white animate-float" style={{ background: "var(--grad)" }}>
        <IconSearch width={20} height={20} />
      </div>
      <h3 className="text-sm font-semibold">{hasDocs ? "Ready when you are" : "How it works"}</h3>
      <p className="mx-auto mt-1 max-w-sm text-xs text-muted">
        {hasDocs ? "Ask a question above. You'll see every pipeline stage, timings, cost and the exact sources." : "Index a document on the left, then ask anything about it."}
      </p>
      <div className="mt-5 grid gap-3 text-left sm:grid-cols-2">
        {steps.map((s, i) => (
          <div key={s.t} className="rounded-xl border border-line bg-white/[0.02] p-3 transition-all duration-300 hover:-translate-y-0.5 hover:border-violet/40 animate-fade-up" style={{ animationDelay: `${400 + i * 80}ms` }}>
            <div className="flex items-center gap-2 text-sm font-medium">
              <span className="text-violet">{s.icon}</span>
              {s.t}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">{s.d}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function Metrics({ result, clientMs }: { result: QueryResult; clientMs: number }) {
  const u = result.usage;
  const tiles = [
    { label: "Round trip", value: fmtMs(clientMs), accent: "from-violet to-fuchsia" },
    { label: "Server", value: fmtMs(result.timings.total), accent: "from-fuchsia to-pink-400" },
    { label: "LLM tokens in / out", value: `${u.promptTokens} / ${u.completionTokens}`, accent: "from-pink-400 to-cyan" },
    { label: "Est. cost", value: fmtUsd(u.estCostUsd), accent: "from-cyan to-emerald" },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {tiles.map((t, i) => (
        <div key={t.label} className="glass relative overflow-hidden p-3.5 animate-fade-up" style={{ animationDelay: `${100 + i * 70}ms` }}>
          <div className={`absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${t.accent}`} />
          <div className="text-[10px] uppercase tracking-wider text-faint">{t.label}</div>
          <div className="mt-1 text-lg font-semibold tabular-nums tracking-tight">{t.value}</div>
        </div>
      ))}
      <div className="col-span-full -mt-1 flex flex-wrap gap-x-4 gap-y-1 px-1 font-mono text-[10px] text-faint">
        <span>query embed {u.embedTokens} tok</span>
        <span>rerank units {u.rerankUnits}</span>
        <span>retrieved {result.retrieved}</span>
        {result.model && <span>model {result.model}</span>}
      </div>
    </div>
  );
}
