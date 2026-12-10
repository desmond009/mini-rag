/** Tiny structured logger: one JSON line per event, readable in Vercel logs. */
type Level = "info" | "warn" | "error";

function emit(level: Level, event: string, data: Record<string, unknown> = {}) {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...data });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const log = {
  info: (event: string, data?: Record<string, unknown>) => emit("info", event, data),
  warn: (event: string, data?: Record<string, unknown>) => emit("warn", event, data),
  error: (event: string, data?: Record<string, unknown>) => emit("error", event, data),
};

/** Measures elapsed milliseconds for named pipeline stages. */
export function stopwatch() {
  const t0 = performance.now();
  let last = t0;
  const marks: Record<string, number> = {};
  return {
    lap(name: string) {
      const now = performance.now();
      marks[name] = Math.round(now - last);
      last = now;
    },
    done() {
      return { ...marks, total: Math.round(performance.now() - t0) };
    },
  };
}
