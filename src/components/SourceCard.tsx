"use client";

import { useState } from "react";
import type { Source } from "@/lib/types";
import { IconChevron } from "./icons";

function ScoreBar({ label, value, from, to }: { label: string; value: number; from: string; to: string }) {
  const pct = Math.max(2, Math.min(100, value * 100));
  return (
    <div className="flex items-center gap-2">
      <span className="w-12 text-[10px] uppercase tracking-wider text-faint">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
        <div className="h-full rounded-full animate-grow-x" style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${from}, ${to})` }} />
      </div>
      <span className="w-10 text-right font-mono text-[10px] text-muted">{value.toFixed(3)}</span>
    </div>
  );
}

export function SourceCard({ s, highlighted, index }: { s: Source; highlighted: boolean; index: number }) {
  const [open, setOpen] = useState(false);
  const path = s.section.split(" › ");
  return (
    <article
      id={`source-${s.n}`}
      className={`glass group scroll-mt-24 p-4 transition-all duration-300 animate-fade-up hover:border-white/15 ${
        highlighted ? "source-flash !border-violet/60" : ""
      } ${s.cited ? "" : "opacity-60 hover:opacity-100"}`}
      style={{ animationDelay: `${150 + index * 90}ms` }}
    >
      <header className="flex items-start gap-3">
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
            s.cited ? "text-white" : "border border-line text-muted"
          }`}
          style={s.cited ? { background: "var(--grad)" } : undefined}
        >
          {s.n}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-medium">{s.title}</span>
            <span className="rounded-md bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-faint">chunk #{s.position}</span>
            {s.cited ? (
              <span className="rounded-md bg-emerald/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald">cited</span>
            ) : (
              <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] text-faint">not cited</span>
            )}
          </div>
          <nav className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-muted" aria-label="Section">
            {path.map((p, i) => (
              <span key={i} className="inline-flex items-center gap-1">
                {i > 0 && <span className="text-faint">›</span>}
                <span className={i === path.length - 1 ? "text-fg/80" : ""}>{p}</span>
              </span>
            ))}
          </nav>
        </div>
      </header>

      <div className="mt-3 space-y-1.5">
        <ScoreBar label="rerank" value={s.rerankScore} from="#d946ef" to="#f472b6" />
        <ScoreBar label="cosine" value={s.vectorScore} from="#8b5cf6" to="#22d3ee" />
      </div>

      <div className="relative mt-3">
        <p className={`whitespace-pre-wrap font-mono text-[11.5px] leading-relaxed text-muted ${open ? "" : "line-clamp-4"}`}>{s.text}</p>
        {!open && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[#0b0a14] to-transparent" />}
      </div>
      <button className="mt-2 inline-flex items-center gap-1 text-[11px] text-muted transition-colors hover:text-fg" onClick={() => setOpen((o) => !o)}>
        {open ? "Show less" : "Show full chunk"}
        <IconChevron width={12} height={12} className={`transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
      </button>
    </article>
  );
}
