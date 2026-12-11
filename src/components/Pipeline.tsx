"use client";

import { useEffect, useState } from "react";
import { fmtMs } from "@/lib/types";
import { IconCheck } from "./icons";

const STAGES = [
  { key: "embed", label: "Embed", sub: "llama-text-embed-v2", color: "#8b5cf6" },
  { key: "retrieve", label: "Search", sub: "Pinecone top-20", color: "#a855f7" },
  { key: "mmr", label: "MMR", sub: "λ 0.7 → 8 diverse", color: "#d946ef" },
  { key: "rerank", label: "Rerank", sub: "bge-reranker-v2-m3", color: "#ec4899" },
  { key: "llm", label: "Generate", sub: "Groq gpt-oss", color: "#22d3ee" },
] as const;

type Status = "idle" | "running" | "done" | "error";

/**
 * Visualises the RAG pipeline. While a request is in flight the stages light up in order
 * (an estimate, since the API is not streamed); once the response arrives every stage shows
 * its real server-side duration, plus a waterfall bar of where the time went.
 */
export function Pipeline({ status, timings }: { status: Status; timings?: Record<string, number> }) {
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (status !== "running") return;
    // typical stage durations, used only to pace the animation
    const pace = [380, 220, 80, 380];
    let i = 0;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      setActive(i);
      if (i < pace.length) timer = setTimeout(step, pace[i++]);
    };
    step();
    return () => clearTimeout(timer);
  }, [status]);

  const ran = STAGES.filter((s) => timings && s.key in timings);
  const total = ran.reduce((a, s) => a + (timings?.[s.key] ?? 0), 0) || 1;

  return (
    <div className="glass p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="label">Pipeline</span>
        {status === "done" && timings && (
          <span className="font-mono text-[11px] text-muted animate-fade-up">server {fmtMs(timings.total)}</span>
        )}
        {status === "running" && <span className="font-mono text-[11px] text-violet">running…</span>}
      </div>

      <ol className="flex items-start">
        {STAGES.map((s, i) => {
          const done = status === "done" && timings && s.key in timings;
          const skipped = status === "done" && timings && !(s.key in timings);
          const isActive = status === "running" && i === active;
          const passed = status === "running" && i < active;
          return (
            <li key={s.key} className="flex flex-1 items-start last:flex-none">
              <div className="flex w-16 flex-col items-center text-center sm:w-20">
                <div className="relative">
                  {isActive && (
                    <span className="absolute inset-0 rounded-full animate-ping-soft" style={{ background: s.color }} />
                  )}
                  <div
                    className={`relative flex h-9 w-9 items-center justify-center rounded-full border text-xs font-semibold transition-all duration-500 ${
                      done || passed
                        ? "border-transparent text-white"
                        : isActive
                          ? "border-transparent text-white scale-110"
                          : skipped
                            ? "border-dashed border-line text-faint"
                            : "border-line text-faint"
                    }`}
                    style={done || passed || isActive ? { background: s.color, boxShadow: `0 0 22px -4px ${s.color}` } : undefined}
                  >
                    {done || passed ? <IconCheck width={15} height={15} /> : i + 1}
                  </div>
                </div>
                <div className={`mt-2 text-[11px] font-medium ${isActive || done ? "text-fg" : "text-muted"}`}>{s.label}</div>
                <div className="hidden text-[10px] leading-tight text-faint sm:block">{s.sub}</div>
                <div className="mt-0.5 h-4 font-mono text-[10px] text-muted">
                  {done ? fmtMs(timings![s.key]) : skipped ? "skipped" : ""}
                </div>
              </div>
              {i < STAGES.length - 1 && (
                <div className="mt-[18px] h-[2px] flex-1 overflow-hidden rounded bg-white/[0.07]">
                  <div
                    className={`h-full transition-all duration-500 ${passed ? "flow-line" : ""}`}
                    style={{
                      width: done || passed || (status === "done" && !skipped) ? "100%" : "0%",
                      background: done ? `linear-gradient(90deg, ${s.color}, ${STAGES[i + 1].color})` : undefined,
                    }}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {status === "done" && ran.length > 0 && (
        <div className="mt-4 animate-fade-up">
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-white/5">
            {ran.map((s, i) => (
              <div
                key={s.key}
                className="h-full animate-grow-x"
                title={`${s.label}: ${fmtMs(timings![s.key])}`}
                style={{
                  width: `${((timings![s.key] ?? 0) / total) * 100}%`,
                  background: s.color,
                  animationDelay: `${i * 90}ms`,
                }}
              />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-muted">
            {ran.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                {s.label} {Math.round(((timings![s.key] ?? 0) / total) * 100)}%
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
