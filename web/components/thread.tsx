"use client";

import {
  ComposerPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAui,
  useAuiState,
  type DataMessagePartProps,
} from "@assistant-ui/react";
import { MarkdownTextPrimitive } from "@assistant-ui/react-markdown";
import dynamic from "next/dynamic";
import { EXAMPLE } from "./preferences-form";
import { TraceStep } from "./trace-step";

// A2UI uses web components, so it only renders in the browser.
const A2uiPlan = dynamic(() => import("./a2ui-plan").then((m) => m.A2uiPlan), {
  ssr: false,
  loading: () => <div className="h-40 animate-pulse rounded-2xl bg-white" />,
});

export function Thread() {
  return (
    <ThreadPrimitive.Root className="flex h-full min-h-[80vh] flex-col rounded-2xl border border-[var(--line)] bg-[var(--card)]">
      <ThreadPrimitive.Viewport className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
        <ThreadPrimitive.Empty>
          <Welcome />
        </ThreadPrimitive.Empty>
        <ThreadPrimitive.Messages components={{ UserMessage, AssistantMessage }} />
      </ThreadPrimitive.Viewport>
      <Composer />
    </ThreadPrimitive.Root>
  );
}

function Welcome() {
  const aui = useAui();
  const ideas = [
    "A chill Saturday in Bengaluru, ₹1500 for one, afternoon to night",
    "Mumbai with my parents, ₹4000, 10 AM to 6 PM, they can't walk much",
    "Something fun this Saturday",
  ];
  return (
    <div className="mx-auto max-w-xl py-10 text-center">
      <p className="text-lg font-medium">What does your perfect Saturday look like?</p>
      <p className="mt-2 text-sm text-[var(--muted)]">
        Fill in the form, try the example, or just type. You will see every step the agent takes.
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <button className="chip" onClick={() => aui.thread().append(`Plan my Saturday:\n${JSON.stringify(EXAMPLE, null, 2)}`)}>
          Try the example
        </button>
        {ideas.map((t) => (
          <button key={t} className="chip" onClick={() => aui.thread().append(t)}>
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}

// The form sends "Plan my Saturday:" plus JSON. Show it as a short readable card instead of raw JSON.
function FormRequest({ data }: { data: Record<string, unknown> }) {
  const list = (v: unknown) => (Array.isArray(v) ? v.join(", ") : typeof v === "string" ? v : "");
  const rows: [string, string][] = [
    ["City", list(data.city)],
    ["Budget", list(data.budget)],
    ["Time", list(data.available_time)],
    ["Mood", list(data.mood)],
    ["Interests", list(data.interests)],
    ["Constraints", list(data.constraints)],
  ].filter(([, v]) => v) as [string, string][];
  return (
    <div className="space-y-0.5">
      <p className="font-medium">Plan my Saturday</p>
      {rows.map(([k, v]) => (
        <p key={k}>
          <span className="text-white/60">{k}:</span> {v}
        </p>
      ))}
    </div>
  );
}

function UserText({ text }: { text: string }) {
  const m = text.match(/^Plan my Saturday:\s*(\{[\s\S]*\})\s*$/);
  if (m) {
    try {
      return <FormRequest data={JSON.parse(m[1])} />;
    } catch {
      /* fall through to plain text */
    }
  }
  return <>{text}</>;
}

function UserMessage() {
  return (
    <MessagePrimitive.Root className="flex justify-end">
      <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-[var(--ink)] px-4 py-2 text-sm text-white">
        <MessagePrimitive.Parts components={{ Text: UserText }} />
      </div>
    </MessagePrimitive.Root>
  );
}

function AssistantMessage() {
  return (
    <MessagePrimitive.Root className="space-y-2">
      <MessagePrimitive.Parts
        components={{
          Text: MarkdownText,
          tools: { Fallback: TraceStep },
          data: {
            by_name: { a2ui: PlanPart, clarify: ClarifyPart, error: ErrorPart, notice: NoticePart },
            Fallback: () => null,
          },
        }}
      />
      <ThinkingIndicator />
    </MessagePrimitive.Root>
  );
}

function ThinkingIndicator() {
  const running = useAuiState((s) => s.message.status?.type === "running");
  const empty = useAuiState((s) => s.message.parts.filter((p) => p.type !== "data").length === 0);
  if (!running || !empty) return null;
  return <p className="animate-pulse text-sm text-[var(--muted)]">Thinking...</p>;
}

function MarkdownText() {
  return <MarkdownTextPrimitive className="prose prose-sm max-w-none text-sm leading-relaxed [&_strong]:font-semibold" />;
}

function PlanPart({ data }: DataMessagePartProps<{ surfaceId: string; messages: unknown[] }>) {
  return <A2uiPlan surfaceId={data.surfaceId} messages={data.messages} />;
}

function ClarifyPart({ data }: DataMessagePartProps<{ questions: string[]; suggestions?: string[] }>) {
  const aui = useAui();
  const isRunning = useAuiState((s) => s.thread.isRunning);
  return (
    <div className="rounded-2xl border border-[var(--line)] bg-amber-50 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">A quick question first</p>
      <ul className="mt-2 space-y-1 text-sm">
        {data.questions.map((q: string) => (
          <li key={q}>{q}</li>
        ))}
      </ul>
      {data.suggestions?.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {data.suggestions.map((s: string) => (
            <button key={s} className="chip" disabled={isRunning} onClick={() => aui.thread().append(s)}>
              {s}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function NoticePart({ data }: DataMessagePartProps<{ kind?: string; message: string }>) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      <span className="mt-0.5 font-semibold">Rate limit</span>
      <span>{data.message}</span>
    </div>
  );
}

function ErrorPart({ data }: DataMessagePartProps<{ message: string; kind?: string; retryable?: boolean }>) {
  const rateLimited = data.kind === "rate_limit";
  const aui = useAui();
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const lastUserText = useAuiState((s) => {
    const last = [...s.thread.messages].reverse().find((m) => m.role === "user");
    return last?.parts.map((p) => (p.type === "text" ? p.text : "")).join("") ?? "";
  });
  return (
    <div
      className={`rounded-2xl border p-4 text-sm ${rateLimited ? "border-amber-300 bg-amber-50" : "border-red-200 bg-red-50"}`}
    >
      <p className={`font-medium ${rateLimited ? "text-amber-900" : "text-red-800"}`}>
        {rateLimited ? "Rate limited by the AI model provider" : "Something went wrong"}
      </p>
      <p className={`mt-1 ${rateLimited ? "text-amber-800" : "text-red-700"}`}>{data.message}</p>
      {data.retryable && lastUserText ? (
        <button
          className={`mt-3 rounded-lg px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50 ${rateLimited ? "bg-amber-700" : "bg-red-700"}`}
          disabled={isRunning}
          onClick={() => aui.thread().append(lastUserText)}
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}

function Composer() {
  return (
    <ComposerPrimitive.Root className="flex items-end gap-2 border-t border-[var(--line)] p-3">
      <ComposerPrimitive.Input
        placeholder="Describe your Saturday, or answer the agent's question..."
        className="max-h-40 flex-1 resize-none rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
        rows={1}
        autoFocus
      />
      <ThreadPrimitive.If running={false}>
        <ComposerPrimitive.Send className="rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white disabled:opacity-40">
          Send
        </ComposerPrimitive.Send>
      </ThreadPrimitive.If>
      <ThreadPrimitive.If running>
        <ComposerPrimitive.Cancel className="rounded-xl border border-[var(--line)] px-4 py-2 text-sm">Stop</ComposerPrimitive.Cancel>
      </ThreadPrimitive.If>
    </ComposerPrimitive.Root>
  );
}
