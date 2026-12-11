import assert from "node:assert/strict";
import { test } from "node:test";
import { cosine, mmr } from "../src/lib/mmr";

test("cosine basics", () => {
  assert.equal(cosine([1, 0], [1, 0]), 1);
  assert.equal(cosine([1, 0], [0, 1]), 0);
});

test("mmr prefers a diverse second pick over a near-duplicate", () => {
  const q = [1, 0, 0];
  const cands = [
    [0.95, 0.31, 0], // best match
    [0.94, 0.33, 0.01], // near duplicate of #0
    [0.8, 0, 0.6], // relevant but different
  ];
  assert.deepEqual(mmr(q, cands, 2, 0.5), [0, 2]);
  assert.deepEqual(mmr(q, cands, 2, 1), [0, 1]); // λ=1 is pure relevance
});

test("normalizeModelText converts look-alike citation brackets and hyphens", async () => {
  const { normalizeModelText } = await import("../src/lib/rag");
  assert.equal(normalizeModelText("HD‑40 uses 40‑watt panels【1】 and ［2］"), "HD-40 uses 40-watt panels[1] and [2]");
  assert.equal(normalizeModelText("costs ₹0.045【1†L1-L2】【4†L2-L5】."), "costs ₹0.045[1][4].");
});
