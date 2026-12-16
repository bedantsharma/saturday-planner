import { tracingEnabled } from "./tracing.ts";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { createUIMessageStreamResponse, type UIMessage } from "ai";
import { searchCache } from "./lru-cache.ts";
import { buildPrompt, runChat } from "./run.ts";

const app = new Hono();

const allowed = (process.env.ALLOWED_ORIGINS ?? "*").split(",").map((s) => s.trim());
app.use("*", cors({ origin: (origin) => (allowed.includes("*") || allowed.includes(origin) || /\.vercel\.app$/.test(origin) ? origin : null), allowMethods: ["GET", "POST", "OPTIONS"] }));

app.get("/", (c) => c.text("Saturday Planner agent is running. POST /api/chat"));
app.get("/health", (c) =>
  c.json({
    ok: true,
    model: `${process.env.MODEL_PROVIDER ?? "google-vertex"}/${process.env.MODEL_ID ?? "gemini-4-hydrogen"}`,
    search: !!process.env.TAVILY_API_KEY,
    searchCache: searchCache.stats(),
    tracing: tracingEnabled,
  }),
);

app.post("/api/chat", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { messages?: UIMessage[]; id?: string };
  const messages = body.messages ?? [];
  if (!buildPrompt(messages)) return c.json({ error: "Empty message" }, 400);
  const stream = runChat(messages, body.id ?? crypto.randomUUID());
  return createUIMessageStreamResponse({ stream });
});

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => console.log(`Saturday Planner agent listening on :${port}`));
