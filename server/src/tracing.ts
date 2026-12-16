// Langfuse tracing (OpenTelemetry). Each chat turn is one trace:
//   agent "saturday-planner"  →  generation per model call, tool/retriever/guardrail per tool call.
// It is a no-op when LANGFUSE_PUBLIC_KEY / LANGFUSE_SECRET_KEY are not set.
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { propagateAttributes, startActiveObservation } from "@langfuse/tracing";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import type { AgentEvent } from "@earendil-works/pi-agent-core";

export const tracingEnabled = !!(process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY);

let processor: LangfuseSpanProcessor | undefined;
if (tracingEnabled) {
  processor = new LangfuseSpanProcessor();
  new NodeTracerProvider({ spanProcessors: [processor] }).register();
}

type Obs = { update: (a: Record<string, unknown>) => unknown; end: () => void; startObservation: (...a: any[]) => Obs };

const TOOL_TYPES: Record<string, string> = {
  web_search: "retriever",
  fetch_page: "retriever",
  validate_plan: "guardrail",
};

const clip = (s: string, n = 4000) => (s.length > n ? `${s.slice(0, n)}… [${s.length - n} more chars]` : s);

function compactMessage(m: any) {
  if (!m) return m;
  if (typeof m.content === "string") return { role: m.role, content: clip(m.content) };
  const parts = (m.content ?? []).map((c: any) => {
    if (c.type === "text") return { type: "text", text: clip(c.text) };
    if (c.type === "toolCall") return { type: "tool_call", name: c.name, arguments: c.arguments };
    if (c.type === "thinking") return { type: "thinking", text: clip(c.thinking ?? "", 1500) };
    return { type: c.type };
  });
  return { role: m.role, ...(m.toolName ? { tool: m.toolName } : {}), content: parts };
}

export interface RunTracer {
  onEvent: (e: AgentEvent, contextMessages: () => unknown[]) => void;
  run: <T>(fn: () => Promise<T>) => Promise<T>;
  setOutput: (output: unknown) => void;
}

export function createRunTracer(meta: { sessionId: string; input: string; model: string; systemPrompt: string }): RunTracer {
  if (!tracingEnabled) return { onEvent: () => {}, run: (fn) => fn(), setOutput: () => {} };

  let root: Obs | undefined;
  let generation: Obs | undefined;
  let generationCount = 0;
  let output: unknown;
  const tools = new Map<string, Obs>();

  return {
    setOutput: (o) => (output = o),
    run: async (fn) => {
      try {
        return await propagateAttributes({ sessionId: meta.sessionId, traceName: "saturday-plan", tags: ["saturday-planner"], metadata: { model: meta.model } }, () =>
          startActiveObservation(
            "saturday-planner",
            async (obs) => {
              root = obs as unknown as Obs;
              root.update({ input: meta.input });
              try {
                return await fn();
              } finally {
                root.update({ output });
              }
            },
            { asType: "agent" },
          ),
        );
      } finally {
        void processor?.forceFlush().catch(() => {});
      }
    },
    onEvent: (e, contextMessages) => {
      if (!root) return;
      if (e.type === "message_start" && (e.message as any).role === "assistant") {
        generationCount++;
        const ctx = contextMessages().slice(-12).map(compactMessage);
        generation = root.startObservation(
          `llm-call-${generationCount}`,
          { model: meta.model, input: generationCount === 1 ? [{ role: "system", content: meta.systemPrompt }, ...ctx] : ctx },
          { asType: "generation" },
        );
      } else if (e.type === "message_end" && (e.message as any).role === "assistant" && generation) {
        const m = e.message as any;
        const u = m.usage ?? {};
        generation.update({
          output: compactMessage(m),
          usageDetails: { input: u.input ?? 0, output: u.output ?? 0, cache_read_input_tokens: u.cacheRead ?? 0 },
          ...(u.cost ? { costDetails: { input: u.cost.input ?? 0, output: u.cost.output ?? 0, total: u.cost.total ?? 0 } } : {}),
          metadata: { stopReason: m.stopReason },
          ...(m.stopReason === "error" ? { level: "ERROR", statusMessage: m.errorMessage } : {}),
        });
        generation.end();
        generation = undefined;
      } else if (e.type === "tool_execution_start") {
        tools.set(e.toolCallId, root.startObservation(e.toolName, { input: e.args }, { asType: TOOL_TYPES[e.toolName] ?? "tool" }));
      } else if (e.type === "tool_execution_end") {
        const obs = tools.get(e.toolCallId);
        if (!obs) return;
        const text = (e.result?.content ?? []).map((c: any) => c.text ?? "").join("\n");
        const { profile, ...details } = (e.result?.details ?? {}) as Record<string, unknown>;
        obs.update({
          output: clip(text, 8000),
          metadata: { ...details, ...(profile ? { profile } : {}), durationMs: e.durationMs },
          ...(e.isError ? { level: "ERROR", statusMessage: clip(text, 300) } : {}),
        });
        obs.end();
        tools.delete(e.toolCallId);
      }
    },
  };
}
