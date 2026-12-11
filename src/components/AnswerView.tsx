"use client";

import type { ReactNode } from "react";
import type { Source } from "@/lib/types";

/**
 * Renders the model's answer: a small, safe markdown subset (bold, inline code, bullet
 * lists, code fences) plus clickable [n] citation badges with a hover preview of the
 * source. Words fade in with a short stagger.
 */
export function AnswerView({
  text,
  sources,
  onCite,
}: {
  text: string;
  sources: Source[];
  onCite: (n: number) => void;
}) {
  let wordIndex = 0;
  const delay = () => ({ animationDelay: `${Math.min(wordIndex++ * 18, 1400)}ms` });

  const inline = (line: string, key: string): ReactNode[] =>
    line.split(/(\[\d+\]|\*\*[^*]+\*\*|`[^`]+`)/g).flatMap((part, i): ReactNode[] => {
      if (!part) return [];
      const k = `${key}-${i}`;
      const cite = part.match(/^\[(\d+)\]$/);
      if (cite) {
        const n = Number(cite[1]);
        const src = sources.find((s) => s.n === n);
        return [
          <span key={k} className="group relative z-10 inline-block animate-word hover:z-50 focus-within:z-50" style={delay()}>
            <button className="cite" onClick={() => onCite(n)} aria-label={`Show source ${n}`}>
              {n}
            </button>
            {src && (
              <span
                role="tooltip"
                className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 w-72 -translate-x-1/2 translate-y-1 rounded-xl border border-white/10 bg-[#121020] p-3 text-left text-[11px] leading-relaxed text-muted opacity-0 shadow-2xl backdrop-blur-xl transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100 max-sm:w-60"
              >
                <span className="mb-1 block font-medium text-fg">{src.section}</span>
                <span className="line-clamp-4 whitespace-pre-line">{src.text}</span>
              </span>
            )}
          </span>,
        ];
      }
      if (/^\*\*[^*]+\*\*$/.test(part))
        return [
          <strong key={k} className="font-semibold text-white animate-word" style={delay()}>
            {part.slice(2, -2)}
          </strong>,
        ];
      if (/^`[^`]+`$/.test(part))
        return [
          <code key={k} className="rounded-md bg-white/[0.07] px-1.5 py-0.5 font-mono text-[0.85em] text-cyan animate-word" style={delay()}>
            {part.slice(1, -1)}
          </code>,
        ];
      return part.split(/(\s+)/).map((w, j) =>
        /^\s+$/.test(w) ? (
          w
        ) : (
          <span key={`${k}-${j}`} className="animate-word inline-block" style={delay()}>
            {w}
          </span>
        ),
      );
    });

  const blocks: ReactNode[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      const code: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      blocks.push(
        <pre key={i} className="my-2 overflow-x-auto rounded-xl border border-line bg-black/40 p-3 font-mono text-xs text-cyan animate-word" style={delay()}>
          {code.join("\n")}
        </pre>,
      );
      continue;
    }
    const bullet = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (bullet) {
      blocks.push(
        <div key={i} className="flex gap-2.5 py-0.5">
          <span className="mt-[0.55em] h-1.5 w-1.5 shrink-0 rounded-full bg-gradient-to-br from-violet to-fuchsia" />
          <span>{inline(bullet[1], `l${i}`)}</span>
        </div>,
      );
    } else if (line.trim()) {
      blocks.push(
        <p key={i} className="py-0.5">
          {inline(line, `l${i}`)}
        </p>,
      );
    } else {
      blocks.push(<div key={i} className="h-2" />);
    }
  }

  return <div className="text-[15px] leading-7 text-fg/90">{blocks}</div>;
}
