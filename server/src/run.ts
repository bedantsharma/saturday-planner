import { isRateLimit } from "./llm.ts";
import { createUIMessageStream, type UIMessage } from "ai";
import { buildAgent, type AgentEvent, getModel } from "./agent.ts";
import { newRunContext } from "./context.ts";
import type { Plan } from "./plan-schema.ts";
import { createRunTracer } from "./tracing.ts";

export function messageText(m: UIMessage) {
  return m.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("")
    .trim();
}

/** Turns the chat history into one prompt. Each request runs a fresh agent, so the transcript carries context. */
/** The last plan shown in this chat, carried in the cards' data part. */
export function previousPlan(messages: UIMessage[]): { plan: Plan; profile?: unknown } | undefined {
  for (const m of [...messages].reverse()) {
    if (m.role !== "assistant") continue;
    for (const part of [...m.parts].reverse()) {
      const p = part as { type: string; data?: { plan?: Plan; profile?: unknown } };
      if (p.type === "data-a2ui" && p.data?.plan?.stops?.length) return { plan: p.data.plan, profile: p.data.profile };
    }
  }
  return undefined;
}

export function buildPrompt(messages: UIMessage[]) {
  const turns = messages.filter((m) => m.role === "user" || m.role === "assistant");
  const last = turns.at(-1);
  const earlier = turns.slice(0, -1).slice(-8);
  const history = earlier
    .map((m) => {
      const t = messageText(m) || (m.role === "assistant" ? "(showed tool results or a plan)" : "");
      return t ? `${m.role === "user" ? "User" : "You"}: ${t}` : "";
    })
    .filter(Boolean)
    .join("\n");
  const latest = last ? messageText(last) : "";
  const prev = previousPlan(messages);
  if (prev) {
    const brief = {
      ...prev.plan,
      stops: prev.plan.stops.map(({ image_url: _img, ...st }) => st),
    };
    return `Conversation so far:\n${history}\n\nThe plan you already showed (JSON, already checked against real sources):\n${JSON.stringify(brief)}\n\nLatest message from the user:\n${latest}\n\nThis is a follow-up. First decide what the user wants. If they only ask a question about the plan (why these places, how to get there, what to wear, is it kid-friendly), answer it in 2-4 plain sentences from the plan and its sources and call no tools at all; the cards are already on screen. Only if they want the plan changed or shown again: start from the plan above; keep every stop the user didn't ask to change, and don't search again for them. Search and read pages only for new places. If they only want it shown again or worded differently, call validate_plan and show_plan with the same plan. Call parse_preferences only if they changed city, budget, time, mood, interests or constraints.`;
  }
  return history ? `Conversation so far:\n${history}\n\nLatest message from the user:\n${latest}\n\nCombine everything the user has told you so far.` : latest;
}

export type FriendlyError = { kind: "rate_limit" | "config" | "other"; message: string };

export function classifyError(raw: string): FriendlyError {
  const r = raw.toLowerCase();
  if (isRateLimit(raw))
    return {
      kind: "rate_limit",
      message:
        "Google's Gemini API is rate limiting this app right now: our free quota got more requests than it allows, and the backup models were busy too. This is a limit on the model provider's side, not a bug in the planner. Please wait a minute and try again.",
    };
  if (r.includes("not configured") || r.includes("api key") || r.includes("401") || r.includes("403") || r.includes("permission"))
    return { kind: "config", message: "The server can't reach the AI model (its key isn't set up correctly). Please try again later." };
  return { kind: "other", message: "Something went wrong while planning. Please try again." };
}

export function friendlyError(raw: string) {
  return classifyError(raw).message;
}


/** Runs one agent turn and returns an AI SDK UI message stream (text, tool steps, plan cards, errors). */
export function runChat(messages: UIMessage[], sessionId: string, opts: { model?: ReturnType<typeof getModel> } = {}) {
  const prompt = buildPrompt(messages);
  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      const ctx = newRunContext(writer, sessionId);
      // A follow-up starts from the last plan: its profile, its sources and its photos.
      const prev = previousPlan(messages);
      if (prev) {
        if (prev.profile) ctx.profile = prev.profile;
        for (const st of [...prev.plan.stops, ...(prev.plan.backup?.stops ?? [])]) {
          const area = "area" in st ? st.area : "";
          ctx.sources.set(st.source_url, { url: st.source_url, title: st.name, text: `${st.name} ${area}`, kind: "previous" });
          if ("image_url" in st && st.image_url) ctx.images.set(st.image_url, { description: st.name, pageUrl: st.source_url });
        }
      }
      const agent = buildAgent(ctx, opts);
      let textId: string | null = null;
      let finalText = "";
      let lastError: string | undefined;

      writer.write({ type: "data-trace", data: { kind: "start", at: Date.now() } } as never);

      const userText = messages.at(-1) ? messageText(messages.at(-1)!) : prompt;
      const tracer = createRunTracer({ sessionId, input: userText, model: `${agent.state.model.provider}/${agent.state.model.id}`, systemPrompt: agent.state.systemPrompt });

      const runTag = `[run ${ctx.runId}]`;
      const t0 = Date.now();
      const log = (msg: string) => console.log(`${runTag} +${((Date.now() - t0) / 1000).toFixed(1)}s ${msg}`);
      log(prev ? `follow-up, starting from the last plan (${prev.plan.stops.length} stops)` : "new plan");
      agent.subscribe((e: AgentEvent) => {
        try {
          tracer.onEvent(e, () => agent.state.messages);
        } catch (err) {
          console.warn(runTag, "tracing failed:", (err as Error).message);
        }
        if (e.type === "tool_execution_start") log(`tool start ${e.toolName} ${e.toolCallId}`);
        if (e.type === "tool_execution_end") log(`tool end ${e.toolName} ${e.toolCallId} ${e.isError ? "error" : "ok"} ${e.durationMs ?? "-"}ms`);
        if (e.type === "message_end" && (e.message as { role?: string }).role === "assistant") {
          const m = e.message as { stopReason?: string; model?: string };
          log(`model reply ${m.model ?? ""} stop=${m.stopReason}`);
        }
        switch (e.type) {
          case "message_update": {
            const ev = e.assistantMessageEvent;
            if (ev.type === "text_delta") {
              if (!textId) {
                textId = crypto.randomUUID();
                writer.write({ type: "text-start", id: textId });
              }
              writer.write({ type: "text-delta", id: textId, delta: ev.delta });
              finalText += ev.delta;
            }
            break;
          }
          case "message_end": {
            if (textId) {
              writer.write({ type: "text-end", id: textId });
              textId = null;
            }
            const msg = e.message as { role?: string; stopReason?: string; errorMessage?: string };
            if (msg.role === "assistant" && msg.stopReason === "error") lastError = msg.errorMessage ?? "unknown error";
            break;
          }
          case "tool_execution_start":
            writer.write({ type: "tool-input-available", toolCallId: e.toolCallId, toolName: e.toolName, input: e.args ?? {} });
            break;
          case "tool_execution_end": {
            const details = (e.result?.details ?? {}) as Record<string, unknown>;
            if (e.isError) {
              const text = e.result?.content?.[0]?.text ?? "Tool failed";
              writer.write({ type: "tool-output-error", toolCallId: e.toolCallId, errorText: String(text).slice(0, 400) });
            } else {
              const { profile: _p, ...rest } = details;
              writer.write({ type: "tool-output-available", toolCallId: e.toolCallId, output: { ...rest, durationMs: e.durationMs } });
            }
            break;
          }
        }
      });
      try {
        await tracer.run(async () => {
          await agent.prompt(prompt);
          tracer.setOutput({ text: finalText, plan: ctx.plan ?? null, validateRounds: ctx.validateRounds, usedFallbackData: ctx.usedFallbackData });
        });
      } catch (err) {
        lastError = (err as Error).message;
      }
      if (lastError) {
        console.error("[agent]", lastError);
        const { kind, message } = classifyError(lastError);
        writer.write({ type: "data-error", data: { message, kind, retryable: true } } as never);
      }
      writer.write({ type: "data-trace", data: { kind: "end", at: Date.now() } } as never);
    },
    onError: (err) => friendlyError(String((err as Error)?.message ?? err)),
  });

  return stream;
}
