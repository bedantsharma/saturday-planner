import { createUIMessageStream, type UIMessage } from "ai";
import { buildAgent, type AgentEvent, getModel } from "./agent.ts";
import { newRunContext } from "./context.ts";
import { createRunTracer } from "./tracing.ts";

export function messageText(m: UIMessage) {
  return m.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("")
    .trim();
}

/** Turns the chat history into one prompt. Each request runs a fresh agent, so the transcript carries context. */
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
  return history ? `Conversation so far:\n${history}\n\nLatest message from the user:\n${latest}\n\nCombine everything the user has told you so far.` : latest;
}

export function friendlyError(raw: string) {
  const r = raw.toLowerCase();
  if (r.includes("quota") || r.includes("429") || r.includes("resource_exhausted") || r.includes("rate"))
    return "The AI model is busy or out of quota right now. Please try again in a minute.";
  if (r.includes("not configured") || r.includes("api key") || r.includes("401") || r.includes("403") || r.includes("permission"))
    return "The server can't reach the AI model (its key isn't set up correctly). Please try again later.";
  return "Something went wrong while planning. Please try again.";
}


/** Runs one agent turn and returns an AI SDK UI message stream (text, tool steps, plan cards, errors). */
export function runChat(messages: UIMessage[], sessionId: string, opts: { model?: ReturnType<typeof getModel> } = {}) {
  const prompt = buildPrompt(messages);
  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      const ctx = newRunContext(writer, sessionId);
      const agent = buildAgent(ctx, opts);
      let textId: string | null = null;
      let finalText = "";
      let lastError: string | undefined;

      writer.write({ type: "data-trace", data: { kind: "start", at: Date.now() } } as never);

      const userText = messages.at(-1) ? messageText(messages.at(-1)!) : prompt;
      const tracer = createRunTracer({ sessionId, input: userText, model: `${agent.state.model.provider}/${agent.state.model.id}`, systemPrompt: agent.state.systemPrompt });

      const runTag = `[run ${sessionId.slice(0, 8)}]`;
      const t0 = Date.now();
      const log = (msg: string) => console.log(`${runTag} +${((Date.now() - t0) / 1000).toFixed(1)}s ${msg}`);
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
        writer.write({ type: "data-error", data: { message: friendlyError(lastError), retryable: true } } as never);
      }
      writer.write({ type: "data-trace", data: { kind: "end", at: Date.now() } } as never);
    },
    onError: (err) => friendlyError(String((err as Error)?.message ?? err)),
  });

  return stream;
}
