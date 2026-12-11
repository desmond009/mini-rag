import { tokenizer } from "./tokens";

export interface ChunkOptions {
  chunkTokens: number;
  overlapTokens: number;
}

export interface Chunk {
  text: string;
  section: string;
  position: number; // 0-based chunk index within the document
  tokens: number;
}

interface Unit {
  text: string;
  tokens: number;
  sep: string; // what joins this unit to the previous one: " " (same paragraph), "\n" (next line), "\n\n" (new block)
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-{2,}/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;
// End of sentence = . ! or ? (plus closing quotes/brackets) followed by whitespace.
// Requiring whitespace keeps decimals ("₹0.045", "Gemini 3.5") and versions intact.
const SENTENCE_END = /(?<=[.!?]["')\]*_]*)\s+/;

/**
 * Split a document into sections using markdown headings. The section label is the
 * heading path ("3. Cost Card › Exact Cost per Message"), so a parent heading is kept
 * even when a sub-heading follows it immediately.
 */
export function splitSections(text: string): { section: string; body: string }[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const sections: { section: string; body: string }[] = [];
  const stack: { level: number; title: string }[] = [];
  let label = "Introduction";
  let body: string[] = [];
  let inFence = false;
  const push = () => {
    if (body.join("").trim()) sections.push({ section: label, body: body.join("\n") });
    body = [];
  };
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const m = inFence ? null : line.match(HEADING);
    if (!m) {
      body.push(line);
      continue;
    }
    push();
    const level = m[1].length;
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    stack.push({ level, title: m[2].replace(/[*_`]/g, "").trim() });
    // the H1 is usually the document title, so leave it out of the path once there are deeper headings
    const path = stack.length > 1 && stack[0].level === 1 ? stack.slice(1) : stack;
    label = path.map((h) => h.title).join(" › ");
  }
  push();
  return sections;
}

/**
 * Break a section body into units that are never split further:
 * - prose paragraphs → sentences
 * - list items → one unit per item (line breaks kept)
 * - tables → groups of rows, each group repeating the header row so it stays readable on its own
 * Anything longer than `maxTokens` is hard-split on token boundaries.
 */
function toUnits(body: string, maxTokens: number): Unit[] {
  const enc = tokenizer();
  const units: Unit[] = [];
  const add = (text: string, sep: string) => {
    const t = text.trim();
    if (!t) return;
    const ids = enc.encode(t);
    if (ids.length <= maxTokens) {
      units.push({ text: t, tokens: ids.length, sep });
      return;
    }
    for (let i = 0; i < ids.length; i += maxTokens) {
      const slice = ids.slice(i, i + maxTokens);
      units.push({ text: enc.decode(slice), tokens: slice.length, sep: i === 0 ? sep : " " });
    }
  };

  for (const block of body.split(/\n\s*\n/)) {
    const lines = block.split("\n").filter((l) => l.trim());
    if (!lines.length) continue;

    if (lines.length >= 2 && TABLE_ROW.test(lines[0]) && TABLE_DIVIDER.test(lines[1])) {
      const header = `${lines[0].trim()}\n${lines[1].trim()}`;
      const headerTokens = enc.encode(header).length;
      let group: string[] = [];
      let groupTokens = headerTokens;
      const flushRows = () => {
        if (group.length) add(`${header}\n${group.join("\n")}`, "\n\n");
        group = [];
        groupTokens = headerTokens;
      };
      for (const row of lines.slice(2)) {
        const rt = enc.encode(row).length;
        if (group.length && groupTokens + rt > maxTokens) flushRows();
        group.push(row.trim());
        groupTokens += rt;
      }
      flushRows();
      continue;
    }

    let sep = "\n\n";
    let prose: string[] = [];
    const flushProse = () => {
      if (!prose.length) return;
      const para = prose.join(" ").replace(/\s+/g, " ");
      para.split(SENTENCE_END).forEach((sentence, i) => add(sentence, i === 0 ? sep : " "));
      prose = [];
      sep = "\n";
    };
    for (const line of lines) {
      if (LIST_ITEM.test(line) || TABLE_ROW.test(line)) {
        flushProse();
        add(line, sep);
        sep = "\n";
      } else {
        prose.push(line.trim());
      }
    }
    flushProse();
  }
  return units;
}

/**
 * Section-aware, sentence-packing chunker.
 * - Never crosses a heading boundary, so every chunk has one `section` label.
 * - Packs whole units (sentences, list items, table-row groups) until `chunkTokens` is reached.
 * - Keeps line breaks, so lists and tables stay readable for the LLM and in the UI.
 * - The next chunk starts with the trailing sentences of the previous one
 *   (at least `overlapTokens`), so facts that straddle a boundary are kept intact.
 */
export function chunkText(text: string, opts: ChunkOptions): Chunk[] {
  const { chunkTokens, overlapTokens } = opts;
  if (overlapTokens >= chunkTokens) throw new Error("overlapTokens must be smaller than chunkTokens");
  const chunks: Chunk[] = [];

  for (const { section, body } of splitSections(text)) {
    const units = toUnits(body, chunkTokens - overlapTokens);
    let window: Unit[] = [];
    let windowTokens = 0;
    let fresh = 0; // units in the window that are not overlap carried from the previous chunk

    const flush = () => {
      if (!fresh) return;
      chunks.push({
        text: window.map((u, i) => (i === 0 ? u.text : u.sep + u.text)).join(""),
        section,
        position: chunks.length,
        tokens: windowTokens,
      });
      // carry the tail forward as overlap
      const tail: Unit[] = [];
      let t = 0;
      for (let i = window.length - 1; i >= 0 && t < overlapTokens; i--) {
        tail.unshift(window[i]);
        t += window[i].tokens;
      }
      // avoid an overlap that alone would fill most of the next chunk
      window = t <= overlapTokens * 2 ? tail : [];
      windowTokens = window.reduce((a, u) => a + u.tokens, 0);
      fresh = 0;
    };

    for (const u of units) {
      if (windowTokens + u.tokens > chunkTokens) flush();
      window.push(u);
      windowTokens += u.tokens;
      fresh++;
    }
    flush();
  }
  return chunks;
}
