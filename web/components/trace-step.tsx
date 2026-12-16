"use client";

import { useAuiState, type ToolCallMessagePartProps } from "@assistant-ui/react";

type Args = Record<string, unknown>;

const host = (u: unknown) => {
  try {
    return new URL(String(u)).hostname.replace(/^www\./, "");
  } catch {
    return String(u ?? "");
  }
};

function label(name: string, a: Args): string {
  switch (name) {
    case "parse_preferences":
      return "Understanding your preferences";
    case "web_search":
      return `Searching the web: "${a.query ?? ""}"`;
    case "fetch_page":
      return `Reading ${host(a.url)}${a.window && Number(a.window) > 1 ? ` (part ${a.window})` : ""}`;
    case "estimate_cost":
      return "Adding up the costs";
    case "validate_plan":
      return "Checking timings, budget and sources";
    case "show_plan":
      return "Drawing the plan";
    case "ask_user":
      return "Asking you a question";
    default:
      return name;
  }
}

function summary(name: string, r: Record<string, unknown> | undefined): string | undefined {
  if (!r) return undefined;
  if (typeof r.summary === "string") return r.summary;
  if (name === "validate_plan") {
    const issues = Array.isArray(r.issues) ? r.issues.length : 0;
    return r.ok ? "All checks passed" : `${issues} issue${issues === 1 ? "" : "s"} to fix`;
  }
  if (name === "fetch_page" && r.totalWindows) return `part ${r.window} of ${r.totalWindows}`;
  return undefined;
}

export function TraceStep({ toolName, args, result, isError, status }: ToolCallMessagePartProps) {
  const threadRunning = useAuiState((s) => s.message.status?.type === "running");
  const pending = result === undefined && !isError;
  // A step with no result after the run has ended was cut off (for example by a model error).
  const stopped = pending && (!threadRunning || status.type === "incomplete");
  const running = pending && !stopped;
  const r = (typeof result === "object" && result !== null ? result : undefined) as Record<string, unknown> | undefined;
  const failed = !!isError || (status.type === "incomplete" && !stopped);
  const errorText = failed ? (typeof result === "string" ? result : (r?.error as string | undefined)) : undefined;
  const ms = typeof r?.durationMs === "number" ? r.durationMs : undefined;
  const sum = stopped ? "Stopped before it finished" : failed ? errorText : summary(toolName, r);

  return (
    <details className="group rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2">
        <span
          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ${
            running ? "animate-pulse bg-amber-400" : stopped ? "bg-gray-400" : failed ? "bg-red-500" : "bg-emerald-500"
          }`}
        >
          {running ? "" : stopped ? "–" : failed ? "!" : "✓"}
        </span>
        <span className="min-w-0 flex-1 truncate">{label(toolName, args as Args)}</span>
        {ms !== undefined && <span className="shrink-0 text-xs text-[var(--muted)]">{(ms / 1000).toFixed(1)}s</span>}
        <span className="shrink-0 text-xs text-[var(--muted)] group-open:rotate-90 transition">›</span>
      </summary>
      {sum && <p className={`mt-1 pl-6 text-xs ${failed ? "text-red-600" : "text-[var(--muted)]"}`}>{sum}</p>}
      <div className="mt-2 space-y-2 pl-6">
        <Json title="Input" value={args} />
        {result !== undefined && <Json title={failed ? "Error" : "Output"} value={result} />}
      </div>
    </details>
  );
}

function Json({ title, value }: { title: string; value: unknown }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">{title}</p>
      <pre className="mt-1 max-h-56 overflow-auto rounded-lg bg-white p-2 text-[11px] leading-snug">
        {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}
