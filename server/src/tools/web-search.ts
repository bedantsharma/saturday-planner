import type { AgentTool } from "@earendil-works/pi-agent-core";
import { obj, opt, str, int } from "@earendil-works/pi-schema";
import { type RunContext, textResult } from "../context.ts";
import { searchCache, searchKey } from "../lru-cache.ts";
import { FALLBACK_PLACES, canonicalCity, mapsUrl } from "../fallback-data.ts";

const params = obj({
  query: str({ description: "A specific search, e.g. 'best quiet cafes Gurugram Sector 29 vegetarian'. Include the city." }),
  city: str({ description: "The city being planned for, used for the built-in fallback list" }),
  max_results: opt(int({ minimum: 3, maximum: 8, description: "How many results (default 6)" })),
});

interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

interface SearchImage {
  url: string;
  description: string;
}

interface SearchResult {
  hits: SearchHit[];
  images: SearchImage[];
}

async function tavilySearch(query: string, max: number, signal?: AbortSignal): Promise<SearchResult> {
  const key = process.env.TAVILY_API_KEY;
  if (!key) throw new Error("No search key configured");
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ query, search_depth: "basic", max_results: max, include_answer: false, include_images: true, include_image_descriptions: true }),
    signal: AbortSignal.any([AbortSignal.timeout(12000), ...(signal ? [signal] : [])]),
  });
  if (!res.ok) throw new Error(`Search service returned ${res.status}`);
  const data = (await res.json()) as {
    results?: { title: string; url: string; content: string }[];
    images?: (string | { url: string; description?: string })[];
  };
  return {
    hits: (data.results ?? []).map((r) => ({ title: r.title, url: r.url, snippet: (r.content ?? "").slice(0, 600) })),
    images: (data.images ?? [])
      .map((im) => (typeof im === "string" ? { url: im, description: "" } : { url: im.url, description: (im.description ?? "").slice(0, 140) }))
      .filter((im) => /^https:\/\//.test(im.url))
      .slice(0, 5),
  };
}

export function createWebSearchTool(ctx: RunContext): AgentTool<typeof params> {
  return {
    name: "web_search",
    label: "Search the web",
    description:
      "Searches the live web for places, events, prices and opening hours. Returns titles, URLs and snippets. Run 2-4 focused searches (e.g. one per interest), then read the most useful pages with fetch_page. If live search fails, it returns a built-in list for 5 big Indian cities, clearly labelled.",
    parameters: params,
    execute: async (_id, p, signal) => {
      const max = p.max_results ?? 6;
      let hits: SearchHit[] = [];
      let images: SearchImage[] = [];
      let failure: string | undefined;
      const cached = searchCache.get(searchKey(p.query));
      if (cached?.hits?.length) {
        ({ hits, images } = cached);
      } else {
        try {
          ({ hits, images } = await tavilySearch(p.query, max, signal));
          if (hits.length) searchCache.set(searchKey(p.query), { hits, images });
        } catch (err) {
          failure = (err as Error).message;
        }
      }

      if (hits.length) {
        for (const h of hits) ctx.sources.set(h.url, { url: h.url, title: h.title, text: `${h.title} ${h.snippet}`, kind: "search" });
        for (const im of images) ctx.images.set(im.url, { description: im.description });
        let text = hits.map((h, i) => `${i + 1}. ${h.title}\n   ${h.url}\n   ${h.snippet}`).join("\n\n");
        if (images.length) {
          text += `\n\nImages (use one as a stop's image_url only if its description shows that place):\n${images.map((im) => `- ${im.url}${im.description ? ` | ${im.description}` : ""}`).join("\n")}`;
        }
        return textResult(text, { summary: `${hits.length} results${cached ? " (cached)" : ""}`, hits: hits.map((h) => ({ title: h.title, url: h.url })) });
      }

      // Fallback: built-in list.
      const city = canonicalCity(p.city);
      const places = city ? FALLBACK_PLACES[city] : undefined;
      if (!places) {
        throw new Error(
          `${failure ? `Live search failed (${failure})` : "Live search found nothing"} and there is no built-in list for "${p.city}". Try a broader query once; if that also fails, use ask_user to ask for a nearby big city.`,
        );
      }
      ctx.usedFallbackData = true;
      for (const pl of places) {
        const url = mapsUrl(pl.name, city!);
        ctx.sources.set(url, { url, title: pl.name, text: `${pl.name} ${pl.area} ${pl.note}`, kind: "builtin" });
      }
      const text =
        `LIVE SEARCH ${failure ? `FAILED (${failure})` : "RETURNED NOTHING"}. Using the built-in list for ${city}. Prices and hours are approximate: say so in the plan and set data_source to "builtin".\n\n` +
        places
          .map((pl) => `- ${pl.name} (${pl.area}) | ${pl.category} | ~₹${pl.approxCostPerPerson}/person | Sat ${pl.saturdayHours} | crowd: ${pl.crowd} | veg-friendly: ${pl.vegFriendly} | ${pl.note}\n  source_url: ${mapsUrl(pl.name, city!)}`)
          .join("\n");
      return textResult(text, { summary: `Search unavailable, used built-in ${city} list`, fallback: true });
    },
  };
}
