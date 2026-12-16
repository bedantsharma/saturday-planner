import type { AgentTool } from "@earendil-works/pi-agent-core";
import { arr, int, obj, opt, str } from "@earendil-works/pi-schema";
import { type RunContext, textResult } from "../context.ts";
import { PlanSchema, type Plan, type Stop } from "../plan-schema.ts";
import type { Profile } from "./parse-preferences.ts";
import { planToA2ui } from "../a2ui.ts";

const CAB_PER_HOP_INR = 250; // typical short city cab ride in a metro, per group
const MIN_TRAVEL_GAP_MIN = 15;

const toMin = (hhmm: string) => {
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  return m ? parseInt(m[1]) * 60 + parseInt(m[2]) : NaN;
};
const sameArea = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function travelCost(stops: { area: string }[]) {
  let hops = 0;
  for (let i = 1; i < stops.length; i++) if (!sameArea(stops[i].area, stops[i - 1].area)) hops++;
  return { hops, cost: hops * CAB_PER_HOP_INR };
}

// ---------- estimate_cost ----------
const costParams = obj({
  stops: arr(obj({ name: str(), area: str(), cost_inr: int({ minimum: 0, description: "Cost for the whole group at this stop" }) }, { open: true }), { minItems: 1 }),
});

export function createEstimateCostTool(ctx: RunContext): AgentTool<typeof costParams> {
  return {
    name: "estimate_cost",
    label: "Estimate cost",
    description: `Adds up the stops and the cab rides between different areas (about ₹${CAB_PER_HOP_INR} per hop for the group) and compares the total with the user's budget. Call it on your draft before validate_plan, and use its travel and total numbers in the plan.`,
    parameters: costParams,
    execute: async (_id, p) => {
      const profile = ctx.profile as Profile | undefined;
      const stopsTotal = p.stops.reduce((s, x) => s + x.cost_inr, 0);
      const travel = travelCost(p.stops);
      const total = stopsTotal + travel.cost;
      const budget = profile?.budgetInr;
      const verdict =
        budget === undefined ? "No budget given." : total <= budget ? `Within budget, ₹${budget - total} to spare.` : `Over budget by ₹${total - budget}. Swap the priciest stop for a cheaper or free one.`;
      const lines = p.stops.map((s) => `- ${s.name} (${s.area}): ₹${s.cost_inr}`);
      return textResult(
        `${lines.join("\n")}\nTravel: ${travel.hops} cab hop(s) × ₹${CAB_PER_HOP_INR} = ₹${travel.cost}\nTotal: ₹${total}${budget !== undefined ? ` against a budget of ₹${budget}` : ""}\n${verdict}`,
        { summary: `₹${total}${budget !== undefined ? ` of ₹${budget}` : ""}${budget !== undefined && total > budget ? " (over)" : ""}`, total, travel: travel.cost, stopsTotal },
      );
    },
  };
}

// ---------- validate_plan ----------
const validateParams = obj({ plan: PlanSchema });

function nameFoundIn(name: string, text: string) {
  const hay = text.toLowerCase();
  const words = name.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 3 && !["the", "cafe", "restaurant", "park", "market", "road", "with"].includes(w));
  if (!words.length) return hay.includes(name.toLowerCase());
  return words.some((w) => hay.includes(w));
}

export function checkPlan(plan: Plan, profile: Profile | undefined, ctx: RunContext) {
  const problems: string[] = [];
  const warnings: string[] = [];
  const stops = plan.stops;
  const win = profile?.window;
  const ws = win ? toMin(win.start) : NaN;
  const we = win ? toMin(win.end) : NaN;

  stops.forEach((s: Stop, i) => {
    const a = toMin(s.start);
    const b = toMin(s.end);
    if (Number.isNaN(a) || Number.isNaN(b)) problems.push(`${s.name}: times must be HH:MM.`);
    else if (b <= a) problems.push(`${s.name}: ends before it starts.`);
    if (!Number.isNaN(ws) && a < ws - 15) problems.push(`${s.name} starts at ${s.start}, before the user's window (${win!.start}).`);
    if (!Number.isNaN(we) && b > we + 15) problems.push(`${s.name} ends at ${s.end}, after the user's window (${win!.end}).`);
    if (i > 0) {
      const prev = stops[i - 1];
      const gap = a - toMin(prev.end);
      if (gap < 0) problems.push(`${s.name} overlaps with ${prev.name}.`);
      else if (!sameArea(s.area, prev.area) && gap < MIN_TRAVEL_GAP_MIN)
        problems.push(`No travel time between ${prev.name} (${prev.area}) and ${s.name} (${s.area}). Leave at least ${MIN_TRAVEL_GAP_MIN} minutes.`);
    }
    if (!s.open_saturday) problems.push(`${s.name}: not shown to be open at that time on Saturday. Check a source or replace it.`);
    if (profile?.diet && !s.diet_ok) problems.push(`${s.name} doesn't meet the ${profile.diet} diet.`);
    if (profile?.crowd === "avoid_crowds" && s.crowd_level === "busy") problems.push(`${s.name} is busy at that time, but the user wants to avoid crowds.`);
    const src = ctx.sources.get(s.source_url);
    if (!src) problems.push(`${s.name}: source_url was not returned by web_search or fetch_page in this session. Only use places you actually found.`);
    else if (!nameFoundIn(s.name, src.text)) problems.push(`${s.name}: the name doesn't appear in its source. Use a place named in the source, or read the page with fetch_page.`);
  });

  const sourceKinds = [...ctx.sources.values()].map((x) => x.kind);
  if (!sourceKinds.includes("page") && !sourceKinds.includes("builtin") && !sourceKinds.includes("previous"))
    problems.push("You haven't read any page yet. Use fetch_page on the source of at least one stop to confirm its hours or prices.");

  const travel = travelCost(stops);
  const realTotal = stops.reduce((sum, s) => sum + s.cost_inr, 0) + travel.cost;
  if (Math.abs(realTotal - plan.total_inr) > 50) problems.push(`total_inr says ₹${plan.total_inr} but stops plus travel come to ₹${realTotal}. Use estimate_cost.`);
  if (profile?.budgetInr !== undefined && realTotal > profile.budgetInr) problems.push(`Total ₹${realTotal} is over the ₹${profile.budgetInr} budget.`);
  if (profile?.budgetInr !== undefined && profile.budgetInr < 300 * profile.people && !plan.backup)
    warnings.push("The budget is very tight, so include a free backup option.");
  if (!plan.backup) warnings.push("Add a backup (rain, or cheaper) so the user has a fallback.");
  for (const b of plan.backup?.stops ?? []) {
    if (!ctx.sources.has(b.source_url)) problems.push(`Backup ${b.name}: source_url wasn't found in this session.`);
  }
  return { problems, warnings, realTotal };
}

export function createValidatePlanTool(ctx: RunContext): AgentTool<typeof validateParams> {
  return {
    name: "validate_plan",
    label: "Check the plan",
    description:
      "Checks a draft plan in code: fits the time window and budget, leaves travel time, meets diet and crowd preferences, open on Saturday, and every place appears in a source you actually read. Fix every problem and call it again. You must pass this before show_plan (after 3 attempts, show_plan is allowed with the remaining issues listed).",
    parameters: validateParams,
    execute: async (_id, p) => {
      ctx.validateRounds++;
      const { problems, warnings, realTotal } = checkPlan(p.plan as Plan, ctx.profile as Profile | undefined, ctx);
      ctx.lastValidationOk = problems.length === 0;
      ctx.plan = p.plan;
      const text = problems.length
        ? `FAILED (attempt ${ctx.validateRounds}). Fix these and validate again:\n${problems.map((x) => `- ${x}`).join("\n")}${warnings.length ? `\nAlso: ${warnings.join(" ")}` : ""}`
        : `PASSED. Total ₹${realTotal}.${warnings.length ? ` Suggestions: ${warnings.join(" ")}` : ""} Now call show_plan with this plan.`;
      return textResult(text, {
        summary: problems.length ? `${problems.length} issue(s) to fix` : "All checks passed",
        problems,
        warnings,
        ok: problems.length === 0,
      });
    },
  };
}

// ---------- show_plan ----------

/**
 * A real photo for a stop: the one the model picked if a tool actually returned it,
 * else the preview image of the stop's own source page. Never a URL the model made up.
 */
export function pickImage(stop: Stop, ctx: RunContext): string | undefined {
  if (stop.image_url && ctx.images.has(stop.image_url)) return stop.image_url;
  for (const [url, info] of ctx.images) if (info.pageUrl && info.pageUrl === stop.source_url) return url;
  return undefined;
}
const showParams = obj({ plan: PlanSchema });

export function createShowPlanTool(ctx: RunContext): AgentTool<typeof showParams> {
  return {
    name: "show_plan",
    label: "Show the plan",
    description: "Renders the final plan to the user as cards (one per stop, plus a total and a backup). Call only after validate_plan passed. After this, write one or two short sentences, nothing more.",
    parameters: showParams,
    execute: async (toolCallId, p) => {
      const plan = p.plan as Plan;
      const profile = ctx.profile as Profile | undefined;
      const { problems } = checkPlan(plan, profile, ctx);
      const surfaceId = `plan-${toolCallId.slice(-10)}`;
      const images = plan.stops.map((st) => pickImage(st, ctx));
      const messages = planToA2ui(plan, {
        surfaceId,
        budgetInr: profile?.budgetInr,
        people: profile?.people ?? 1,
        warnings: [...(profile?.assumptions ?? []), ...problems],
        images,
      });
      // The plan and profile ride along with the cards, so a follow-up message can start from them.
      const carried = { ...plan, stops: plan.stops.map((st, i) => ({ ...st, image_url: images[i] })) };
      ctx.writer.write({ type: "data-a2ui", data: { surfaceId, messages, plan: carried, profile } } as never);
      return textResult("Plan shown to the user as cards. Close with one short line, no repetition of the plan.", {
        summary: `${plan.stops.length} stops, ₹${plan.total_inr}`,
        surfaceId,
      });
    },
  };
}

// ---------- ask_user ----------
const askParams = obj({
  questions: arr(str(), { minItems: 1, maxItems: 2, description: "1 or 2 short questions" }),
  suggestions: opt(arr(str(), { maxItems: 4, description: "Short example answers the user can tap, e.g. 'Gurugram, ₹1500'" })),
});

export function createAskUserTool(ctx: RunContext): AgentTool<typeof askParams> {
  return {
    name: "ask_user",
    label: "Ask a question",
    description: "Ask the user 1 or 2 clarifying questions when city or budget is missing, or the city can't be searched. This ends your turn; the user's answer comes in the next message.",
    parameters: askParams,
    execute: async (_id, p) => {
      ctx.writer.write({ type: "data-clarify", data: { questions: p.questions, suggestions: p.suggestions ?? [] } } as never);
      return { ...textResult("Questions shown to the user. Stop here and wait.", { summary: p.questions.join(" ") }), terminate: true };
    },
  };
}
