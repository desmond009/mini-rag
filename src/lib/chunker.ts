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
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;

/** Split a document into sections using markdown headings (or nothing if there are none). */
export function splitSections(text: string): { section: string; body: string }[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const sections: { section: string; body: string }[] = [];
  let current = { section: "Introduction", lines: [] as string[] };
  for (const line of lines) {
    const m = line.match(HEADING);
    if (m) {
      if (current.lines.join("").trim()) sections.push({ section: current.section, body: current.lines.join("\n") });
      current = { section: m[2].trim(), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.lines.join("").trim()) sections.push({ section: current.section, body: current.lines.join("\n") });
  return sections;
}

/** Break text into sentence-sized units; anything still too long is hard-split on tokens. */
function toUnits(body: string, maxTokens: number): Unit[] {
  const enc = tokenizer();
  const paragraphs = body.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  const units: Unit[] = [];
  for (const p of paragraphs) {
    const sentences = p.match(/[^.!?]+(?:[.!?]+["')\]]*|$)\s*/g) ?? [p];
    for (const raw of sentences) {
      const s = raw.trim();
      if (!s) continue;
      const ids = enc.encode(s);
      if (ids.length <= maxTokens) {
        units.push({ text: s, tokens: ids.length });
      } else {
        for (let i = 0; i < ids.length; i += maxTokens) {
          const slice = ids.slice(i, i + maxTokens);
          units.push({ text: enc.decode(slice), tokens: slice.length });
        }
      }
    }
  }
  return units;
}

/**
 * Section-aware, sentence-packing chunker.
 * - Never crosses a heading boundary, so every chunk has one `section` label.
 * - Packs whole sentences until `chunkTokens` is reached.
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
        text: window.map((u) => u.text).join(" "),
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
