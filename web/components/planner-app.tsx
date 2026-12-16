"use client";

import { useChat } from "@ai-sdk/react";
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useAISDKRuntime } from "@assistant-ui/react-ai-sdk";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useMemo, useState } from "react";
import { API_URL } from "./api";
import { type SavedChat, chatTitle, deleteChat, loadChats, newChatId, saveChat } from "./chat-store";
import { PreferencesForm } from "./preferences-form";
import { Thread } from "./thread";

type ServerState = "waking" | "ready" | "down";

export function PlannerApp() {
  // Chat history lives in this browser. Each chat is its own session, remounted by key.
  const [chats, setChats] = useState<SavedChat[]>([]);
  const [active, setActive] = useState<{ id: string; messages: UIMessage[] }>(() => ({ id: newChatId(), messages: [] }));
  useEffect(() => setChats(loadChats()), []);

  const onSave = useCallback((id: string, messages: UIMessage[]) => {
    if (!messages.some((m) => m.role === "user")) return;
    setChats(saveChat({ id, title: chatTitle(messages), updatedAt: Date.now(), messages }));
  }, []);
  const openChat = (c: SavedChat) => setActive({ id: c.id, messages: c.messages });
  const startNew = () => setActive({ id: newChatId(), messages: [] });
  const remove = (id: string) => {
    setChats(deleteChat(id));
    if (id === active.id) startNew();
  };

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
    <ChatSession key={active.id} id={active.id} initialMessages={active.messages} onSave={onSave}>
      <div className="flex min-h-screen flex-col lg:flex-row">
        <ChatHistory chats={chats} activeId={active.id} onOpen={openChat} onNew={startNew} onDelete={remove} />
        <div className="mx-auto flex w-full min-w-0 max-w-6xl flex-1 flex-col gap-6 px-4 py-6 lg:flex-row">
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
      </div>
    </ChatSession>
  );
}

/** One chat: an AI SDK chat wired into assistant-ui, saved to this browser when a reply finishes. */
function ChatSession({
  id,
  initialMessages,
  onSave,
  children,
}: {
  id: string;
  initialMessages: UIMessage[];
  onSave: (id: string, messages: UIMessage[]) => void;
  children: React.ReactNode;
}) {
  const transport = useMemo(() => new DefaultChatTransport({ api: `${API_URL}/api/chat` }), []);
  const chat = useChat({ id, messages: initialMessages, transport });
  const runtime = useAISDKRuntime(chat);
  const { messages, status } = chat;
  // Save only when this session changed the chat, so opening an old chat
  // doesn't move it to the top of the list.
  const changed =
    messages.length !== initialMessages.length ||
    messages.at(-1)?.id !== initialMessages.at(-1)?.id;
  useEffect(() => {
    if (!changed || messages.length === 0) return;
    if (status === "ready" || status === "error" || status === "submitted") onSave(id, messages);
  }, [id, messages, status, onSave, changed]);
  return <AssistantRuntimeProvider runtime={runtime}>{children}</AssistantRuntimeProvider>;
}

function ChatHistory({
  chats,
  activeId,
  onOpen,
  onNew,
  onDelete,
}: {
  chats: SavedChat[];
  activeId: string;
  onOpen: (c: SavedChat) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
}) {
  // A side panel on wide screens (like a chat app's sidebar); a short strip on top on phones.
  return (
    <nav
      aria-label="Your chats"
      className="border-b border-[var(--line)] bg-[#f3eee6] px-3 py-3 lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:border-b-0 lg:border-r lg:py-5"
    >
      <button
        type="button"
        onClick={onNew}
        className="w-full rounded-lg border border-[var(--line)] bg-white px-3 py-2 text-left text-sm font-medium shadow-sm transition hover:border-[var(--accent)]"
      >
        + New chat
      </button>
      <h2 className="mt-4 px-2 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Your chats</h2>
      {chats.length === 0 ? (
        <p className="mt-2 px-2 text-xs text-[var(--muted)]">Your plans show up here. They stay in this browser only.</p>
      ) : (
        <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto lg:max-h-none lg:flex-1">
          {chats.map((c) => (
            <li key={c.id} className="group flex items-center gap-1">
              <button
                type="button"
                onClick={() => onOpen(c)}
                className={`min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left text-sm transition hover:bg-white/70 ${
                  c.id === activeId ? "bg-white font-medium shadow-sm" : ""
                }`}
              >
                <span className="block truncate">{c.title}</span>
                <span className="block text-xs text-[var(--muted)]">
                  {new Date(c.updatedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onDelete(c.id)}
                aria-label={`Delete ${c.title}`}
                className="rounded px-1.5 text-[var(--muted)] opacity-0 transition hover:text-red-600 group-hover:opacity-100 focus:opacity-100"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 hidden px-2 text-[11px] text-[var(--muted)] lg:block">Saved in this browser only.</p>
    </nav>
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
