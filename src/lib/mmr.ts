export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

/**
 * Maximal Marginal Relevance: picks `k` items that are relevant to the query
 * but not redundant with each other.
 *   score = λ·sim(query, d) − (1−λ)·max sim(d, already selected)
 * Returns the indices of the selected candidates in selection order.
 */
export function mmr(query: number[], candidates: number[][], k: number, lambda: number): number[] {
  const relevance = candidates.map((c) => cosine(query, c));
  const selected: number[] = [];
  const remaining = new Set(candidates.map((_, i) => i));
  while (selected.length < Math.min(k, candidates.length)) {
    let best = -1;
    let bestScore = -Infinity;
    for (const i of remaining) {
      const redundancy = selected.length ? Math.max(...selected.map((j) => cosine(candidates[i], candidates[j]))) : 0;
      const score = lambda * relevance[i] - (1 - lambda) * redundancy;
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    selected.push(best);
    remaining.delete(best);
  }
  return selected;
}
