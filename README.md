# Mini RAG

A small, production-minded Retrieval-Augmented Generation app. You paste or upload text, it is chunked and embedded into a hosted vector database, and questions are answered by an LLM. The answers carry inline citations (`[1]`, `[2]`) that map to the source snippets shown below them.

| | |
|---|---|
| **Live demo** | https://mini-rag-gray.vercel.app |
| **Repository** | https://github.com/desmond009/mini-rag |
| **Resume** | RESUME_URL |

Built for the Predusk / ProcessVenue AI Intern assessment (Track B, "Mini RAG").

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Next.js frontend"]
    UI["Paste / upload text<br/>Ask a question<br/>Answer + citations + timings"]
  end

  subgraph API["Next.js route handlers (Vercel Functions, Node.js)"]
    ING["/api/ingest"]
    QRY["/api/query"]
  end

  subgraph Pinecone["Pinecone (hosted)"]
    EMB["Inference: llama-text-embed-v2<br/>1024-d"]
    IDX[("Serverless index 'mini-rag'<br/>cosine, aws us-east-1<br/>namespace per session")]
    RR["Inference: bge-reranker-v2-m3"]
  end

  LLM["Groq Cloud<br/>openai/gpt-oss-120b"]

  UI -- text --> ING
  ING -- "1 chunk (800 tok, 120 overlap)" --> ING
  ING -- "2 embed passages" --> EMB
  ING -- "3 upsert vectors + metadata" --> IDX

  UI -- question --> QRY
  QRY -- "1 embed query" --> EMB
  QRY -- "2 top-20 dense search" --> IDX
  QRY -- "3 MMR (λ 0.7) → 8 diverse" --> QRY
  QRY -- "4 rerank → top 4" --> RR
  QRY -- "5 grounded prompt" --> LLM
  QRY -- "answer, sources, timings, tokens, cost" --> UI
```

**Query flow:** question → query embedding → top-k=20 from Pinecone → MMR keeps 8 diverse candidates → cross-encoder reranker keeps the best 4 (with a minimum score) → LLM answers only from those numbered sources → citations are validated server-side, and each source is flagged *cited* or *not cited*.

API keys stay on the server. The browser only talks to the app's own `/api/*` routes.

## Providers used

| Stage | Provider | Model / setting | Why |
|---|---|---|---|
| Vector DB | Pinecone Serverless (free Starter) | index `mini-rag`, **dimension 1024**, metric **cosine**, `aws/us-east-1` | Hosted, free tier, has its own inference API |
| Embeddings | Pinecone Inference | `llama-text-embed-v2` (1024-d, `input_type` passage/query) | Same key as the DB; accepts up to 2048 tokens per input |
| Reranker | Pinecone Inference (hosted BGE) | `bge-reranker-v2-m3`, `top_n=4`, `truncate=END` | Hosted BGE reranker, allowed by the brief |
| LLM | Groq Cloud | `openai/gpt-oss-120b`, temperature 0.1, reasoning effort low, max 1500 tokens | Free tier, very fast; strongest model on Groq's current list (Llama 3.3 70B was retired) |

Only **two keys** are needed: `PINECONE_API_KEY` and `GROQ_API_KEY`.

## Index / collection config

| Setting | Value |
|---|---|
| Index name | `mini-rag` (env `PINECONE_INDEX`). Created automatically on first use if it doesn't exist |
| Type | Serverless, `aws` / `us-east-1` |
| Dimension | **1024** |
| Metric | cosine |
| Namespace | one per browser session (`s-<random>`), so visitors never see each other's documents. The eval script uses a temporary `eval-<ts>` namespace and deletes it afterwards |
| Vector ID | `<docId>#<position>`, e.g. `3f9a1c0be2d47a11#0003` |
| `docId` | first 16 hex chars of `sha256(title + "\n" + text)` |

**Metadata stored on every vector** (used for citations):

| Field | Example | Purpose |
|---|---|---|
| `text` | the chunk text | shown as the source snippet and sent to the reranker/LLM |
| `title` | `Helio Orchard company profile` | document title |
| `source` | `pasted-text` / filename | where the text came from |
| `section` | `Warranty and Support` | nearest markdown heading |
| `position` | `2` | chunk index inside the document |
| `doc_id` | `3f9a1c0be2d47a11` | groups the chunks of one document |
| `tokens` | `154` | chunk length |

**Upsert strategy:**
1. IDs are deterministic (content hash + position), so indexing the same document twice is **idempotent**: it overwrites the same records.
2. Before upserting, any existing vectors with the prefix `<docId>#` are listed and deleted, so stale chunks never stay behind.
3. Embeddings are requested in batches of 96 (Pinecone Inference limit), and vectors are upserted in batches of 100.
4. "Clear all" in the UI deletes the session's whole namespace.

## Chunking

Implemented in [`src/lib/chunker.ts`](src/lib/chunker.ts) and unit-tested in [`tests/chunker.test.ts`](tests/chunker.test.ts).

| Parameter | Value |
|---|---|
| Chunk size | **800 tokens** max (`CHUNK_TOKENS`) |
| Overlap | **120 tokens ≈ 15 %** (`CHUNK_OVERLAP_TOKENS`) |
| Tokenizer | `cl100k_base` via `js-tiktoken` (a close proxy for the embedding model's tokenizer) |

How it works:
1. **Section-aware:** the text is split on markdown headings (`#`…`######`, ignoring headings inside code fences). A chunk never crosses a section boundary. The `section` label is the **heading path**, e.g. `3. Itemized Per-Message Cost Card › Exact Cost Paid…`, so a parent heading isn't lost when a sub-heading follows it right away.
2. **Structure-preserving units:** prose paragraphs are split into sentences. A sentence ends at `.`/`!`/`?` followed by whitespace, so decimals and versions like `₹0.045` or `Gemini 3.5` are never split. List items are one unit each. **Markdown tables** are kept as row groups that **repeat the header row**, so a table chunk still makes sense on its own. Line breaks are preserved, so the LLM and the UI see real lists and tables.
3. **Packing:** whole units are packed together until the next one would exceed 800 tokens. A unit longer than the budget is hard-split on token boundaries.
4. **Overlap:** each new chunk starts with the trailing units (≥ 120 tokens) of the previous chunk, so a fact that straddles a boundary is fully present in at least one chunk.
5. The embedded text is prefixed with `title | section`, which gives the vector document-level context.

I chose 800 tokens, the low end of the suggested 800–1,200 range, because the reranker (`bge-reranker-v2-m3`) scores *query + passage* pairs within a ~1,024-token window. Larger chunks would be cut off before reranking.

## Retriever + reranker settings

| Step | Setting |
|---|---|
| Dense retrieval | `topK = 20` candidates, values included (needed for MMR) |
| MMR | `λ = 0.7`, keeps `8`. Score = `λ·cos(q,d) − (1−λ)·max cos(d, selected)` ([`src/lib/mmr.ts`](src/lib/mmr.ts)) |
| Rerank | `bge-reranker-v2-m3`, `top_n = 4` |
| Rerank input | `title › section path` + chunk text, the same context the embedding saw |
| Relevance floor | if the **best** rerank score is `< 0.02`, the app returns a "no answer" message **without calling the LLM**. Otherwise it keeps every passage ≥ 0.02, and always at least the top 2 |

## Answering and no-answer handling

- The system prompt tells the LLM to use only the numbered sources, to cite every factual sentence as `[n]`, and to reply `NO_ANSWER` if the sources don't contain the answer.
- The server removes any citation number that doesn't exist and flags each source as cited or not cited.
- There are three graceful no-answer paths, each with a `reason`:
  - `empty_index`: nothing has been indexed yet
  - `low_relevance`: the reranker found nothing relevant, so no LLM call is made
  - `llm_no_answer`: the model abstained

## Frontend

A dark "aurora" UI built with Next.js and Tailwind CSS. There's no UI or animation library; all motion is plain CSS and respects `prefers-reduced-motion`. Components live in `src/components/`.

- **Add knowledge:** drag and drop a `.txt` / `.md` file, browse for one, paste text, or load the sample. A live character and approximate token count is shown, and <kbd>⌘ Enter</kbd> indexes. Indexed documents appear as cards with chunk count, tokens per chunk, time and cost.
- **Ask:** a search bar with a gradient focus ring, one-click sample questions, and recent questions.
- **Pipeline view:** the five stages (embed → search → MMR → rerank → generate) light up in order while a request runs. Because the API doesn't stream, this part is an estimate. When the response arrives, each stage shows its **real server-side duration**, plus a waterfall bar of where the time went.
- **Answer:** words fade in one by one. A small, safe markdown subset is rendered (bold, inline code, lists, code blocks). **Citation badges** `[n]` show a hover preview of the source (section + snippet), and clicking one scrolls to and highlights the matching source card.
- **Sources:** each card shows the section path as a breadcrumb, chunk number, a cited / not-cited badge, **score bars** for the rerank and cosine scores, and an expandable chunk text.
- **Timing and cost tiles:** browser round trip, server total, LLM tokens in/out and estimated USD cost (list prices in `config.pricing`), plus query-embed tokens, rerank units, retrieved count and the model that answered.
- Responsive down to 390 px wide. Verified to load with no console errors or warnings.

## Evaluation (gold set)

[`eval/gold.json`](eval/gold.json) has **5 answerable Q/A pairs plus 1 unanswerable question** about [`eval/sample-doc.md`](eval/sample-doc.md). The sample document describes a *fictional* company, so the model can't answer from its training data.

`npm run eval` indexes the document into a temporary namespace, runs every question through the same pipeline as the API, and then deletes the namespace. It measures:

- **Retrieval recall@4**: is the gold section among the 4 reranked sources?
- **Citation precision**: what share of the cited sources come from the gold section?
- **Answer success**: does the answer contain all expected key facts and at least one citation? For the unanswerable question, success means the app abstained.

**Latest run** (`eval/results.json`, 2026-12-11, default settings):

| Metric | Result |
|---|---|
| Answer success rate | **6 / 6** (5 answered with all key facts and citations, plus 1 correct abstention) |
| Retrieval recall@4 (gold section in reranked sources) | **5 / 5** |
| Citation precision (cited sources from the gold section) | **1.00** |
| Median end-to-end latency (server) | ~2.3 s |

| # | Question | Expected key facts | Result |
|---|---|---|---|
| 1 | How many valves can the HD-40 control and what powers it? | 12, 40-watt, solar | ✅ |
| 2 | Is lightning damage covered by the warranty? | HL-2 arrester | ✅ |
| 3 | How long are raw sensor readings kept, and how fast is a deletion request completed? | 24 months, 14 days | ✅ |
| 4 | By how much did the pilot reduce water usage, and what was the main problem found? | 38 %, rodents | ✅ |
| 5 | Who is the CTO and what did she do before? | Priya Nair, embedded systems | ✅ |
| 6 | What is the company's stock ticker on the NSE? *(not in the document)* | abstain | ✅ "couldn't find an answer" |

**Note on precision and recall:** the gold set is small and the sample document has well-separated sections, so these numbers are a *smoke test* that the whole pipeline works end to end, not a benchmark. The first run scored 2/6 even though the answers were right: `gpt-oss-120b` sometimes writes citations as `【1】` and uses non-breaking hyphens (`HD‑40`). The citation parser now normalizes these (`normalizeModelText`, which is unit-tested), and the score went to 6/6. Harder cases I would add next: multi-document questions, questions whose answer spans two chunks, paraphrased questions, and near-miss distractor documents.

## Quick start

```bash
git clone https://github.com/desmond009/mini-rag mini-rag && cd mini-rag
npm install
cp .env.example .env.local     # add PINECONE_API_KEY and GROQ_API_KEY
npm run dev                    # http://localhost:3000
```

The Pinecone index is created automatically on the first ingest. Other commands:

```bash
npm test          # unit tests (chunker, MMR)
npm run eval      # gold-set evaluation (uses real APIs)
npm run lint && npx next typegen && npx tsc --noEmit
docker build -t mini-rag . && docker run -p 3000:3000 --env-file .env.local mini-rag
```

**Deploy (Vercel):** import the repo, add `PINECONE_API_KEY` and `GROQ_API_KEY` as environment variables, and deploy. No other configuration is needed.

## API

| Route | Body | Returns |
|---|---|---|
| `POST /api/ingest` | `{ namespace, title, source?, text }` | `{ docId, chunks, avgChunkTokens, usage, timings }` |
| `POST /api/query` | `{ namespace, question }` | `{ answer, noAnswer, reason, sources[], retrieved, usage, timings }` |
| `POST /api/reset` | `{ namespace }` | `{ ok }` |
| `GET /api/health` | none | current pipeline settings (no secrets) |

Inputs are validated with zod. Upstream errors are mapped to safe messages: 429 → "rate limit, try again", and other failures → 502. Every request writes one structured JSON log line with stage timings and token usage.

## Project layout

```
src/lib/config.ts     all tunables (env-overridable) + price table
src/lib/chunker.ts    section-aware sentence-packing chunker
src/lib/pinecone.ts   REST client: index bootstrap, embed, rerank, upsert, query, delete
src/lib/mmr.ts        maximal marginal relevance
src/lib/llm.ts        Groq chat completions
src/lib/rag.ts        ingest() and answer() pipelines
src/app/api/*         route handlers
src/app/page.tsx      UI
scripts/eval.ts       gold-set evaluation
tests/                node:test unit tests
```

## Remarks (limits, trade-offs, next steps)

**Provider limits and trade-offs**
- **Free tiers:** Groq's free tier allows only 8,000 tokens per minute for `gpt-oss-120b`, which is about 3–4 questions a minute. On a 429 the app waits for the provider's `Retry-After` time (up to 8 s) and retries once. If the LLM is still rate-limited, it falls back to `openai/gpt-oss-20b`, which has its own quota (`LLM_FALLBACK_MODEL`). Only then does it show "rate limit reached, try again in a minute". The model that answered is shown under every answer. The Pinecone Starter plan also caps storage and the number of indexes, which is fine for a demo.
- **Single hosted provider for embed + rerank + DB:** using Pinecone for all three keeps the setup to two API keys and cuts network hops. The downside is vendor coupling. Every model name is an env var, and the clients are small fetch wrappers, so swapping in Cohere/Jina/Voyage only touches one file.
- **Plain REST instead of the Pinecone SDK / LangChain:** this makes every request explicit and easy to debug, and avoids SDK version churn. It means a few more lines of code.
- **Tokenizer proxy:** chunk sizes are counted with `cl100k_base`, not the embedding model's own tokenizer, so they are approximate (within a few percent). `truncate: END` is set as a safety net.
- **MMR runs in the app:** Pinecone has no server-side MMR, so the top-20 vectors are fetched with their values (about 80 KB) and MMR runs in memory. That is cheap at this scale.
- **Cost numbers are estimates** based on list prices. The free tiers actually cost $0.
- **Session isolation uses a random namespace in `localStorage`.** There is no authentication; anyone with the namespace ID could query it. Fine for a demo, not for private data.
- **Upload supports `.txt` / `.md` only.** PDF/DOCX parsing was left out to keep the scope small.
- **No streaming:** the answer is returned in one response so exact token usage is available. The whole pipeline takes about 2–3 s, so this hardly matters for a demo.
- **LLM model change:** I first targeted `llama-3.3-70b-versatile`, but it is no longer available on Groq, so the app uses `openai/gpt-oss-120b` with `reasoning_effort: low`. Its hidden reasoning tokens count toward the prompt/completion token numbers. The model is an env var (`LLM_MODEL`).
- **Small eval set:** 6 questions on one document is a smoke test, not a benchmark.
- **Reranker calibration (found on a real README):** for "Which Firestore collections belong to the Play domain?", dense retrieval ranked the right table **#1**, but the reranker gave it **0.014**, under the 0.02 per-source floor, so the app wrongly said "couldn't find". The reranker had seen only the bare table of backtick-quoted names, while the embedding had also seen the heading. The fix has two parts: (1) the reranker now gets `title › section` + text, which raised the score to **0.537**; (2) the floor now gates only on the *best* score, and the top 2 passages are always kept, because absolute cross-encoder scores aren't comparable across prose and tables.
- **Bug found by testing on a real document:** my first chunker split sentences on every `.`, which turned `₹0.045` into `₹0. 045`, and it flattened markdown tables into one line. The sample eval document is plain prose, so the gold set passed anyway. A real, table-heavy pricing report exposed both bugs. Both are now fixed and covered by unit tests (`tests/chunker.test.ts`). The lesson is that the gold set needs a table- and number-heavy document, which is the first thing I'd add.

**What I'd do next**
- Hybrid search (BM25/sparse + dense) for keyword-heavy queries like IDs and model numbers.
- Stream answers (SSE) and show sources as soon as retrieval finishes.
- PDF/DOCX ingestion with page-level citations.
- A larger eval set scored with Ragas (faithfulness, context precision/recall), run in CI with a regression gate.
- Auth (JWT/OAuth) plus per-user namespaces, Redis rate limiting, and OpenTelemetry traces per pipeline stage.
- A semantic cache for repeated questions.

## Credits

- Scaffolded with `create-next-app` (Next.js, Tailwind CSS). All RAG code in `src/lib` was written for this project.
- The sample document in `eval/` is fictional and was written for this evaluation.
