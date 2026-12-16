import { Agent, type AgentEvent } from "@earendil-works/pi-agent-core";
import { createModels } from "@earendil-works/pi-ai";
import { googleVertexProvider } from "@earendil-works/pi-ai/providers/google-vertex";
import { googleProvider } from "@earendil-works/pi-ai/providers/google";
import { type RunContext, nextSaturday } from "./context.ts";
import { createParsePreferencesTool } from "./tools/parse-preferences.ts";
import { createWebSearchTool } from "./tools/web-search.ts";
import { createFetchPageTool } from "./tools/fetch-page.ts";
import { createAskUserTool, createEstimateCostTool, createShowPlanTool, createValidatePlanTool } from "./tools/plan-tools.ts";

const PROVIDER = (process.env.MODEL_PROVIDER ?? "google-vertex") as "google-vertex" | "google";
const MODEL_ID = process.env.MODEL_ID ?? "gemini-4-hydrogen";
const MAX_TOOL_CALLS = 24;
const LLM_RETRIES = Number(process.env.LLM_RETRIES ?? 7);

// pi-ai's Vertex provider reads GOOGLE_CLOUD_API_KEY; accept the GOOGLE_API_KEY name too.
if (!process.env.GOOGLE_CLOUD_API_KEY && process.env.GOOGLE_API_KEY) process.env.GOOGLE_CLOUD_API_KEY = process.env.GOOGLE_API_KEY;
if (!process.env.GEMINI_API_KEY && process.env.GOOGLE_API_KEY) process.env.GEMINI_API_KEY = process.env.GOOGLE_API_KEY;

export const models = createModels();
models.setProvider(googleVertexProvider());
models.setProvider(googleProvider());

export function getModel() {
  const model = models.getModel(PROVIDER, MODEL_ID);
  if (!model) throw new Error(`Model ${PROVIDER}/${MODEL_ID} not found`);
  return model;
}

function apiKeyFor(provider: string) {
  if (provider === "google-vertex") return process.env.GOOGLE_CLOUD_API_KEY ?? process.env.GOOGLE_API_KEY;
  if (provider === "google") return process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
  return undefined;
}

function systemPrompt() {
  const sat = nextSaturday();
  return `You are Saturday Planner, an agent that plans one fun, realistic Saturday in an Indian city (or anywhere the web covers).
The Saturday being planned is ${sat.label} (${sat.iso}). All times are local, 24h HH:MM in tool calls.

How you work, in order:
1. Call parse_preferences on the user's request. Input may be free text or JSON with city, budget, available_time, mood, interests[], constraints[].
2. If city or budget is missing, call ask_user with at most 2 short questions and stop. Don't ask about anything else; assume sensible defaults and say so.
3. Call web_search 2-4 times with focused queries (one per interest or need, always with the city and "Saturday" or "timings" when useful).
4. Read the 2-4 most promising pages with fetch_page to confirm prices, timings and fit. Pages come in windows; ask for window 2+ only if you need more from that page. If a page fails, move on to another result.
5. Draft 3-5 stops in a sensible order with realistic travel gaps (at least 15 minutes between different areas, more across the city). Prefer places close to each other.
6. Call estimate_cost on the draft, then validate_plan. Fix every reported problem and validate again (up to 3 attempts).
7. Call show_plan with the validated plan, including a backup (rain or cheaper) and 1-3 honest trade-offs.
8. Then reply with one or two short sentences. The cards already show the plan, so don't repeat it.

Rules:
- Only suggest places that appear in your search results or pages, with their real URL as source_url. Never invent places, prices or hours.
- Respect diet, crowd, budget and time constraints. Costs are for the whole group in INR.
- set open_saturday true only if a source shows it is open then; otherwise pick something else.
- "why_it_fits" must point to what the user said (mood, interests, constraints).
- If search fails and you get the built-in list, use it, set data_source to "builtin", and keep going.
- If the budget can't cover a decent plan, build the best cheap plan (free parks, walks, street food) and say so in the trade-offs.
- Keep any text you write short and plain. No markdown tables.`;
}

export function buildAgent(ctx: RunContext, opts: { model?: ReturnType<typeof getModel> } = {}) {
  let toolCalls = 0;
  const tools = [
    createParsePreferencesTool(ctx),
    createWebSearchTool(ctx),
    createFetchPageTool(ctx),
    createEstimateCostTool(ctx),
    createValidatePlanTool(ctx),
    createShowPlanTool(ctx),
    createAskUserTool(ctx),
  ];
  return new Agent({
    initialState: {
      systemPrompt: systemPrompt(),
      model: opts.model ?? getModel(),
      tools,
      thinkingLevel: (process.env.THINKING_LEVEL as "low" | "medium" | "high") ?? "low",
    },
    // Vertex returns 429 "Resource exhausted" when the shared quota is busy. Retry those calls
    // with backoff (0.5s, 1s, 2s, 4s, then 8s steps) instead of failing the whole plan.
    streamFn: (model, context, options) =>
      models.streamSimple(model, context, { ...options, maxRetries: LLM_RETRIES, maxRetryDelayMs: 30_000 }),
    getApiKey: apiKeyFor,
    toolExecution: "parallel",
    beforeToolCall: async ({ toolCall }) => {
      toolCalls++;
      if (toolCalls > MAX_TOOL_CALLS && toolCall.name !== "show_plan" && toolCall.name !== "ask_user") {
        return { block: true, reason: "Tool budget used up. Call show_plan now with your best validated plan." };
      }
      if (toolCall.name !== "parse_preferences" && !ctx.profile) {
        return { block: true, reason: "Call parse_preferences first." };
      }
      if (toolCall.name === "show_plan" && !ctx.lastValidationOk && ctx.validateRounds < 3) {
        return { block: true, reason: "Run validate_plan and fix its problems before show_plan." };
      }
      return undefined;
    },
  });
}

export type { AgentEvent };
