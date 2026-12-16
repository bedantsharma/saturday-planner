// Model calls with rate-limit handling.
// Vertex can answer 429 "Resource exhausted" for a busy or preview model. Each call is retried
// with backoff, and if the main model is still rate limited, the call moves to the next model in
// MODEL_FALLBACKS. Once a run has fallen back it stays on that model, so later steps don't wait.
import { createAssistantMessageEventStream, type AssistantMessageEvent } from "@earendil-works/pi-ai";
import type { StreamFn } from "@earendil-works/pi-agent-core";

type StreamSimple = (...args: Parameters<StreamFn>) => ReturnType<StreamFn>;
type GetModel = (id: string) => Parameters<StreamFn>[0] | undefined;

const RETRIES_BEFORE_FALLBACK = Number(process.env.LLM_RETRIES ?? 3);
const LAST_MODEL_RETRIES = 6;

export function isRateLimit(text: string | undefined) {
  const t = (text ?? "").toLowerCase();
  return t.includes("429") || t.includes("resource_exhausted") || t.includes("resource exhausted") || t.includes("rate limit") || t.includes("quota");
}

/** Signature value Google documents for replaying function calls the current model did not sign. */
const SKIP_THOUGHT_SIGNATURE = "skip_thought_signature_validator";

/**
 * Gemini 3+ rejects a function call in the current turn that has no thought signature, and
 * pi-ai drops the signatures of calls another model made. So after a mid-run fallback, the
 * earlier calls (made by the main model) would fail with 400 "missing a thought_signature".
 * Fill any missing signature with Google's documented skip value before the request goes out.
 */
export function fillMissingThoughtSignatures(payload: unknown) {
  const contents = (payload as { contents?: { role?: string; parts?: Record<string, unknown>[] }[] })?.contents;
  if (!Array.isArray(contents)) return undefined;
  let changed = false;
  for (const c of contents) {
    if (c?.role !== "model" || !Array.isArray(c.parts)) continue;
    for (const part of c.parts) {
      if (part && "functionCall" in part && !part.thoughtSignature) {
        part.thoughtSignature = SKIP_THOUGHT_SIGNATURE;
        changed = true;
      }
    }
  }
  return changed ? payload : undefined;
}

export function fallbackModelIds(primary: string) {
  return (process.env.MODEL_FALLBACKS ?? "gemini-3.5-flash,gemini-3-flash-preview")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s && s !== primary);
}

/** A stream function for one run that retries rate limits and falls back to other models. */
export function createRunStreamFn(
  streamSimple: StreamSimple,
  getModel: GetModel,
  log: (msg: string) => void,
  onFallback?: (from: string, to: string) => void,
): StreamFn {
  let pinned: Parameters<StreamFn>[0] | undefined;

  return async (model, context, options) => {
    const chain = [pinned ?? model, ...(pinned ? [] : fallbackModelIds(model.id).map(getModel).filter((m) => !!m))] as Parameters<StreamFn>[0][];
    for (let i = 0; i < chain.length; i++) {
      const m = chain[i];
      const last = i === chain.length - 1;
      const userOnPayload = options?.onPayload;
      const source = await streamSimple(m, context, {
        ...options,
        maxRetries: last ? LAST_MODEL_RETRIES : RETRIES_BEFORE_FALLBACK,
        maxRetryDelayMs: 30_000,
        onPayload: async (payload, mdl) => {
          const replaced = userOnPayload ? await userOnPayload(payload, mdl) : undefined;
          const body = replaced ?? payload;
          return fillMissingThoughtSignatures(body) ?? replaced;
        },
      });
      const it = source[Symbol.asyncIterator]();
      const first = await it.next();
      const ev = first.value as AssistantMessageEvent | undefined;
      if (!last && ev?.type === "error" && ev.reason === "error" && isRateLimit(ev.error.errorMessage)) {
        log(`model ${m.id} rate limited, trying ${chain[i + 1].id}`);
        continue;
      }
      if (m !== model && !pinned) {
        pinned = m;
        log(`using fallback model ${m.id} for the rest of this run`);
        onFallback?.(model.id, m.id);
      }
      // Hand back a stream that starts with the event we already read.
      const out = createAssistantMessageEventStream();
      void (async () => {
        if (!first.done && ev) out.push(ev);
        if (!first.done) {
          for (;;) {
            const n = await it.next();
            if (n.done) break;
            out.push(n.value as AssistantMessageEvent);
          }
        }
        out.end();
      })();
      return out;
    }
    throw new Error("unreachable");
  };
}
