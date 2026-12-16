// Per-request state shared by the tools in one agent run.
import type { UIMessageStreamWriter } from "ai";

export interface SeenSource {
  url: string;
  title: string;
  text: string; // snippet or page text, used to check that named places were really found
  kind: "search" | "page" | "builtin" | "previous";
}

export interface RunContext {
  writer: UIMessageStreamWriter;
  sources: Map<string, SeenSource>;
  validateRounds: number;
  lastValidationOk: boolean;
  usedFallbackData: boolean;
  profile?: unknown;
  plan?: unknown;
  sessionId: string;
  /** Image URLs seen in search results or page metadata, keyed by URL, with where they came from. */
  images: Map<string, { description: string; pageUrl?: string }>;
  /** Short random id that tags this run's log lines. */
  runId: string;
}

export function newRunContext(writer: UIMessageStreamWriter, sessionId: string): RunContext {
  return {
    writer,
    sources: new Map(),
    validateRounds: 0,
    lastValidationOk: false,
    usedFallbackData: false,
    sessionId,
    runId: crypto.randomUUID().slice(0, 8),
    images: new Map(),
  };
}

export function textResult(text: string, details: Record<string, unknown> = {}) {
  return { content: [{ type: "text" as const, text }], details };
}

/** The coming Saturday in India, as a readable date. Today counts if it is Saturday. */
export function nextSaturday(now = new Date()): { iso: string; label: string } {
  const ist = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const add = (6 - ist.getDay() + 7) % 7;
  ist.setDate(ist.getDate() + add);
  const iso = `${ist.getFullYear()}-${String(ist.getMonth() + 1).padStart(2, "0")}-${String(ist.getDate()).padStart(2, "0")}`;
  const label = ist.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return { iso, label };
}
