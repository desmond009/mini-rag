/**
 * Minimal eval over the gold set in eval/gold.json.
 * Ingests eval/sample-doc.md into a throwaway namespace, runs every question through
 * the exact same pipeline the API uses, and reports:
 *   - retrieval hit rate / recall@k : was the gold section among the reranked sources?
 *   - citation precision           : share of cited sources that come from the gold section
 *   - answer success               : answer contains every expected key fact (or correctly abstains)
 * Run: npm run eval   (needs PINECONE_API_KEY and GROQ_API_KEY in .env.local)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { assertServerEnv } from "../src/lib/config";
import { deleteNamespace } from "../src/lib/pinecone";
import { answer, ingest } from "../src/lib/rag";

interface Gold {
  question: string;
  expected: string[];
  goldSection: string | null;
  expectNoAnswer?: boolean;
}

async function main() {
  assertServerEnv();
  const gold: Gold[] = JSON.parse(readFileSync("eval/gold.json", "utf8"));
  const doc = readFileSync("eval/sample-doc.md", "utf8");
  const ns = `eval-${Date.now()}`;

  await ingest({ namespace: ns, text: doc, title: "Helio Orchard company profile", source: "eval/sample-doc.md" });
  await new Promise((r) => setTimeout(r, 8000)); // serverless indexes are eventually consistent

  const rows = [];
  let hits = 0, answerable = 0, success = 0, citedTotal = 0, citedCorrect = 0;
  try {
    for (const g of gold) {
      const r = await answer(ns, g.question);
      const sections = r.sources.map((s) => s.section);
      const cited = r.sources.filter((s) => s.cited);
      const lower = r.answer.toLowerCase();
      let ok: boolean;
      let hit: boolean | null = null;
      if (g.expectNoAnswer) {
        ok = r.noAnswer;
      } else {
        answerable++;
        hit = g.goldSection !== null && sections.includes(g.goldSection);
        if (hit) hits++;
        citedTotal += cited.length;
        citedCorrect += cited.filter((s) => s.section === g.goldSection).length;
        ok = !r.noAnswer && g.expected.every((e) => lower.includes(e.toLowerCase())) && cited.length > 0;
      }
      if (ok) success++;
      rows.push({ question: g.question, ok, hit, cited: cited.map((s) => s.section), ms: r.timings.total, answer: r.answer });
      console.log(`${ok ? "PASS" : "FAIL"}  ${g.question}\n      -> ${r.answer.replace(/\s+/g, " ").slice(0, 160)}`);
    }
  } finally {
    await deleteNamespace(ns);
  }

  const summary = {
    date: new Date().toISOString().slice(0, 10),
    questions: gold.length,
    answerSuccessRate: `${success}/${gold.length}`,
    retrievalRecallAtK: `${hits}/${answerable}`,
    citationPrecision: citedTotal ? +(citedCorrect / citedTotal).toFixed(2) : null,
    medianLatencyMs: rows.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(rows.length / 2)],
  };
  console.log("\nSummary:", summary);
  writeFileSync("eval/results.json", JSON.stringify({ summary, rows }, null, 2) + "\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
