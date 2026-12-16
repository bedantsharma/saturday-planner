// Chat history kept in this browser only (localStorage). No sign-in: each visitor sees their own chats.
import type { UIMessage } from "ai";

export interface SavedChat {
  id: string;
  title: string;
  updatedAt: number;
  messages: UIMessage[];
}

const KEY = "saturday-planner:chats:v1";
const MAX_CHATS = 20;

export function loadChats(): SavedChat[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as SavedChat[]) : [];
    return Array.isArray(list) ? list.filter((c) => c && c.id && Array.isArray(c.messages)) : [];
  } catch {
    return [];
  }
}

function write(list: SavedChat[]) {
  // If storage is full, drop the oldest chats until it fits.
  let items = [...list].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHATS);
  while (items.length) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(items));
      return items;
    } catch {
      items = items.slice(0, -1);
    }
  }
  window.localStorage.removeItem(KEY);
  return items;
}

export function saveChat(chat: SavedChat): SavedChat[] {
  return write([chat, ...loadChats().filter((c) => c.id !== chat.id)]);
}

export function deleteChat(id: string): SavedChat[] {
  return write(loadChats().filter((c) => c.id !== id));
}

/** A short title from the first thing the user asked. */
export function chatTitle(messages: UIMessage[]): string {
  const first = messages.find((m) => m.role === "user");
  const text = first?.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim() ?? "";
  const form = text.match(/^Plan my Saturday:\s*(\{[\s\S]*\})\s*$/);
  if (form) {
    try {
      const f = JSON.parse(form[1]) as { city?: string; mood?: string; budget?: string };
      return [f.city, f.mood, f.budget].filter(Boolean).join(" · ") || "Saturday plan";
    } catch {}
  }
  return text.length > 60 ? `${text.slice(0, 57)}...` : text || "New chat";
}

export function newChatId() {
  return `chat-${crypto.randomUUID()}`;
}
