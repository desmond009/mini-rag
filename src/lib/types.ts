/** Shapes returned by the API routes, shared by the UI components. */
export interface Source {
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

export interface QueryResult {
  answer: string;
  noAnswer: boolean;
  reason: string | null;
  model?: string;
  retrieved: number;
  sources: Source[];
  timings: Record<string, number>;
  usage: { embedTokens: number; rerankUnits: number; promptTokens: number; completionTokens: number; estCostUsd: number };
}

export interface IngestResult {
  docId: string;
  chunks: number;
  avgChunkTokens: number;
  timings: Record<string, number>;
  usage: { embedTokens: number; estCostUsd: number };
}

export interface IndexedDoc extends IngestResult {
  title: string;
}

export const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`);
export const fmtUsd = (n: number) => (n < 0.0001 ? "< $0.0001" : `$${n.toFixed(4)}`);
