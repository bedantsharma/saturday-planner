import type { AgentTool } from "@earendil-works/pi-agent-core";
import { int, obj, opt, str } from "@earendil-works/pi-schema";
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { LruCache } from "../lru-cache.ts";
import { type RunContext, textResult } from "../context.ts";

const WINDOW_CHARS = 6000;

const params = obj({
  url: str({ description: "A URL from web_search results" }),
  window: opt(int({ minimum: 1, description: "Which window of the page to read, starting at 1. Ask for 2, 3... to read further into the same page; later windows come from cache." })),
});

interface CachedPage {
  title: string;
  text: string;
  fetchedAt: number;
  via: "direct" | "tavily-extract";
  /** The page's own preview image (og:image / twitter:image), if any. */
  image?: string;
}

function metaImage(document: { querySelector(sel: string): { getAttribute(name: string): string | null } | null }, base: string) {
  for (const sel of ['meta[property="og:image"]', 'meta[name="og:image"]', 'meta[name="twitter:image"]', 'meta[property="twitter:image"]']) {
    const v = document.querySelector(sel)?.getAttribute("content");
    if (!v) continue;
    try {
      const u = new URL(v, base);
      if (u.protocol === "https:") return u.toString();
    } catch {}
  }
  return undefined;
}

// Whole cleaned pages in an LRU cache (50 pages, 30 minutes), shared across requests.
// Window 2, 3... of a page are served from here without fetching again.
const pageCache = new LruCache<CachedPage>(50, 30 * 60 * 1000);

function clean(text: string) {
  return text.replace(/ /g, " ").replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*\n+/g, "\n\n").trim();
}

async function fetchDirect(url: string, signal?: AbortSignal): Promise<CachedPage> {
  const res = await fetch(url, {
    headers: {
      "user-agent": "Mozilla/5.0 (compatible; SaturdayPlanner/1.0; +https://github.com/bedantsharma/saturday-planner)",
      accept: "text/html,application/xhtml+xml",
    },
    redirect: "follow",
    signal: AbortSignal.any([AbortSignal.timeout(12000), ...(signal ? [signal] : [])]),
  });
  if (!res.ok) throw new Error(`Page returned ${res.status}`);
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("html") && !type.includes("text")) throw new Error(`Not a web page (${type || "unknown type"})`);
  const html = await res.text();
  const { document } = parseHTML(html);
  const image = metaImage(document as never, res.url || url);
  const article = new Readability(document as unknown as Document).parse();
  const text = clean(article?.textContent ?? document.body?.textContent ?? "");
  return { title: article?.title || document.title || url, text, fetchedAt: Date.now(), via: "direct", image };
}

async function fetchViaTavily(url: string, signal?: AbortSignal): Promise<CachedPage | undefined> {
  const key = process.env.TAVILY_API_KEY;
  if (!key) return undefined;
  const res = await fetch("https://api.tavily.com/extract", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ urls: [url], extract_depth: "basic" }),
    signal: AbortSignal.any([AbortSignal.timeout(20000), ...(signal ? [signal] : [])]),
  });
  if (!res.ok) return undefined;
  const data = (await res.json()) as { results?: { url: string; raw_content: string }[] };
  const raw = data.results?.[0]?.raw_content;
  return raw ? { title: url, text: clean(raw), fetchedAt: Date.now(), via: "tavily-extract" } : undefined;
}

async function loadPage(url: string, signal?: AbortSignal): Promise<CachedPage> {
  const hit = pageCache.get(url);
  if (hit) return hit;
  let page: CachedPage | undefined;
  let directError: Error | undefined;
  try {
    page = await fetchDirect(url, signal);
  } catch (err) {
    directError = err as Error;
  }
  // Pages built with JavaScript come back nearly empty; try the extract service once.
  if (!page || page.text.length < 400) {
    const extracted = await fetchViaTavily(url, signal).catch(() => undefined);
    if (extracted && extracted.text.length > (page?.text.length ?? 0)) page = { ...extracted, image: page?.image };
  }
  if (!page || page.text.length < 200) {
    throw new Error(`Couldn't read this page (${directError?.message ?? "almost no text"}). Skip it and try another result.`);
  }
  pageCache.set(url, page);
  return page;
}

export function createFetchPageTool(ctx: RunContext): AgentTool<typeof params> {
  return {
    name: "fetch_page",
    label: "Read a page",
    description: `Reads a whole web page as clean text and serves it in windows of about ${WINDOW_CHARS} characters. Window 1 fetches and caches the page; ask for window 2, 3... to read further into the same page. Each result says how many windows there are. Use it to check prices, opening hours, menus and whether a place suits the user. If a page can't be read, skip it and try another URL.`,
    parameters: params,
    execute: async (_id, p, signal) => {
      // Hard cap so one slow site can't hold up the whole plan.
      const page = await Promise.race([
        loadPage(p.url, signal),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("This page took too long to load. Skip it and try another result.")), 25_000)),
      ]);
      const total = Math.max(1, Math.ceil(page.text.length / WINDOW_CHARS));
      const n = Math.min(p.window ?? 1, total);
      const chunk = page.text.slice((n - 1) * WINDOW_CHARS, n * WINDOW_CHARS);
      const prev = ctx.sources.get(p.url);
      ctx.sources.set(p.url, {
        url: p.url,
        title: page.title,
        text: `${prev?.text ?? ""}\n${page.title}\n${chunk}`,
        kind: "page",
      });
      if (page.image) ctx.images.set(page.image, { description: page.title, pageUrl: p.url });
      const header = `${page.title}\n${p.url}\n${page.image ? `Image: ${page.image}\n` : ""}Window ${n} of ${total}${n < total ? ` (more available: call again with window ${n + 1})` : " (end of page)"}\n\n`;
      return textResult(header + chunk, {
        summary: `${page.title.slice(0, 70)} (window ${n}/${total})`,
        url: p.url,
        window: n,
        totalWindows: total,
        hasMore: n < total,
      });
    },
  };
}
