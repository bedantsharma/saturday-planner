"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/react-ai-sdk";
import { useEffect, useState } from "react";
import { API_URL } from "./api";
import { PreferencesForm } from "./preferences-form";
import { Thread } from "./thread";

type ServerState = "waking" | "ready" | "down";

export function PlannerApp() {
  const runtime = useChatRuntime({
    transport: new AssistantChatTransport({ api: `${API_URL}/api/chat` }),
  });

  // The backend runs on Render's free plan, which sleeps when idle. Ping it on load.
  const [server, setServer] = useState<ServerState>("waking");
  useEffect(() => {
    let cancelled = false;
    const ping = async (tries: number) => {
      try {
        const res = await fetch(`${API_URL}/health`, { cache: "no-store" });
        if (!cancelled) setServer(res.ok ? "ready" : "down");
      } catch {
        if (cancelled) return;
        if (tries > 0) setTimeout(() => ping(tries - 1), 5000);
        else setServer("down");
      }
    };
    ping(12);
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <div className="mx-auto flex min-h-screen max-w-6xl flex-col gap-6 px-4 py-6 lg:flex-row">
        <aside className="lg:w-80 lg:shrink-0">
          <div className="lg:sticky lg:top-6 space-y-4">
            <header>
              <h1 className="text-2xl font-semibold tracking-tight">Perfect Saturday Planner</h1>
              <p className="mt-1 text-sm text-[var(--muted)]">
                Tell it your city, budget, time and mood. It searches the web, reads the pages, checks the budget and
                timings, and gives you a plan with a reason for every stop.
              </p>
              <ServerBadge state={server} />
            </header>
            <PreferencesForm />
          </div>
        </aside>
        <main className="min-w-0 flex-1">
          <Thread />
        </main>
      </div>
    </AssistantRuntimeProvider>
  );
}

function ServerBadge({ state }: { state: ServerState }) {
  const map = {
    waking: { dot: "bg-amber-400 animate-pulse", text: "Waking the agent server (free plan, can take ~30s)" },
    ready: { dot: "bg-emerald-500", text: "Agent server ready" },
    down: { dot: "bg-red-500", text: "Agent server not reachable right now" },
  } as const;
  const s = map[state];
  return (
    <p className="mt-3 flex items-center gap-2 text-xs text-[var(--muted)]">
      <span className={`inline-block h-2 w-2 rounded-full ${s.dot}`} />
      {s.text}
    </p>
  );
}
