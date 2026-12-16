// Optional Supabase persistence: sessions, messages, plans and a search cache.
// Everything here is best-effort; the agent works without a database.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null | undefined;

function db(): SupabaseClient | null {
  if (client !== undefined) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  client = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
  return client;
}

export const dbEnabled = () => !!db();

async function safe<T>(fn: (c: SupabaseClient) => PromiseLike<T>): Promise<T | undefined> {
  const c = db();
  if (!c) return undefined;
  try {
    return await fn(c);
  } catch (err) {
    console.warn("[db]", (err as Error).message);
    return undefined;
  }
}

export async function saveMessage(sessionId: string, role: "user" | "assistant", content: string) {
  await safe(async (c) => {
    await c.from("sessions").upsert({ id: sessionId, updated_at: new Date().toISOString() });
    await c.from("messages").insert({ session_id: sessionId, role, content });
  });
}

export async function savePlan(sessionId: string, plan: unknown, profile: unknown) {
  await safe((c) => c.from("plans").insert({ session_id: sessionId, plan, profile }));
}

export async function getCachedSearch(query: string): Promise<unknown | undefined> {
  const res = await safe((c) =>
    c
      .from("search_cache")
      .select("results, created_at")
      .eq("query", query.toLowerCase().trim())
      .gte("created_at", new Date(Date.now() - 24 * 3600 * 1000).toISOString())
      .maybeSingle(),
  );
  return (res as { data?: { results?: unknown } } | undefined)?.data?.results;
}

export async function putCachedSearch(query: string, results: unknown) {
  await safe((c) =>
    c.from("search_cache").upsert({ query: query.toLowerCase().trim(), results, created_at: new Date().toISOString() }),
  );
}
