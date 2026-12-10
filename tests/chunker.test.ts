import assert from "node:assert/strict";
import { test } from "node:test";
import { chunkText, splitSections } from "../src/lib/chunker";
import { countTokens } from "../src/lib/tokens";

const sentence = (i: number) => `Sentence number ${i} talks about irrigation valves and solar panels in some detail.`;
const longBody = Array.from({ length: 400 }, (_, i) => sentence(i)).join(" ");

test("splits markdown into sections", () => {
  const s = splitSections("intro text\n# Alpha\na\n## Beta\nb");
  assert.deepEqual(s.map((x) => x.section), ["Introduction", "Alpha", "Beta"]);
});

test("chunks respect the token budget", () => {
  const chunks = chunkText(longBody, { chunkTokens: 200, overlapTokens: 30 });
  assert.ok(chunks.length > 5);
  for (const c of chunks) assert.ok(c.tokens <= 200, `chunk has ${c.tokens} tokens`);
  for (const c of chunks) assert.ok(Math.abs(countTokens(c.text) - c.tokens) <= 3);
});

test("consecutive chunks overlap", () => {
  const chunks = chunkText(longBody, { chunkTokens: 200, overlapTokens: 30 });
  for (let i = 1; i < chunks.length; i++) {
    const lastSentence = chunks[i - 1].text.split(". ").pop()!;
    assert.ok(chunks[i].text.includes(lastSentence.slice(0, 30)), `chunk ${i} does not overlap with ${i - 1}`);
  }
});

test("chunks never cross sections and positions are sequential", () => {
  const chunks = chunkText(`# A\n${longBody}\n# B\nshort section text here.`, { chunkTokens: 200, overlapTokens: 30 });
  assert.equal(chunks.at(-1)!.section, "B");
  assert.equal(chunks.at(-1)!.text, "short section text here.");
  chunks.forEach((c, i) => assert.equal(c.position, i));
});

test("hard-splits a giant sentence without punctuation", () => {
  const blob = "word ".repeat(2000);
  const chunks = chunkText(blob, { chunkTokens: 300, overlapTokens: 45 });
  for (const c of chunks) assert.ok(c.tokens <= 300);
  assert.ok(chunks.length >= 7);
});
