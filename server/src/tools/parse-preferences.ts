import type { AgentTool } from "@earendil-works/pi-agent-core";
import { arr, int, obj, opt, str } from "@earendil-works/pi-schema";
import { StringEnum } from "@earendil-works/pi-ai";
import { type RunContext, textResult } from "../context.ts";
import { canonicalCity } from "../fallback-data.ts";

const params = obj({
  raw_input: str({ description: "The user's request, word for word" }),
  city: opt(str({ description: "City or area the user named. Leave out if they named none." })),
  budget_text: opt(str({ description: "Budget as the user wrote it, e.g. 'under 1000', '2k', 'Rs 3000 for two'. Leave out if none." })),
  people: opt(int({ description: "How many people are going, if said", minimum: 1, maximum: 20 })),
  available_time: opt(str({ description: "Time window as written, e.g. '2pm to 10pm', 'evening', '5 hours'" })),
  mood: opt(str({ description: "Mood, e.g. chill, adventurous, romantic, social" })),
  interests: opt(arr(str(), { description: "Interests, e.g. food, music, outdoors, art" })),
  constraints: opt(arr(str(), { description: "Constraints, e.g. vegetarian, no crowds, no alcohol, metro only" })),
  crowd_preference: opt(StringEnum(["avoid_crowds", "any", "lively"] as const, { description: "Crowd preference if the user hinted at one" })),
});

export interface Profile {
  city?: string;
  hasFallbackData: boolean;
  budgetInr?: number;
  budgetIsPerPerson: boolean;
  people: number;
  window: { start: string; end: string; hours: number; assumed: boolean };
  mood?: string;
  interests: string[];
  constraints: string[];
  diet?: "vegetarian" | "vegan" | "jain";
  crowd: "avoid_crowds" | "any" | "lively";
  missing: string[];
  assumptions: string[];
}

export function parseBudget(text?: string): { amount?: number; perPerson: boolean } {
  if (!text) return { perPerson: false };
  const t = text.toLowerCase().replace(/,/g, "");
  const m = t.match(/(\d+(?:\.\d+)?)\s*(k|thousand|lakh)?/);
  if (!m) return { perPerson: false };
  let amount = parseFloat(m[1]);
  if (m[2] === "k" || m[2] === "thousand") amount *= 1000;
  if (m[2] === "lakh") amount *= 100000;
  const perPerson = /per (person|head)|each|pp\b/.test(t);
  return { amount: Math.round(amount), perPerson };
}

function to24(h: number, mer?: string) {
  if (mer === "pm" && h < 12) return h + 12;
  if (mer === "am" && h === 12) return 0;
  return h;
}
const hhmm = (h: number, m = 0) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

export function parseWindow(text?: string): Profile["window"] {
  const t = (text ?? "").toLowerCase();
  const range = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|to|till|until|–)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (range) {
    const endMer = range[6];
    const startMer = range[3] ?? endMer;
    let sh = to24(parseInt(range[1]), startMer);
    let eh = to24(parseInt(range[4]), endMer);
    if (!range[6] && eh <= sh) eh += 12;
    const sm = parseInt(range[2] ?? "0");
    const em = parseInt(range[5] ?? "0");
    if (eh > 24) eh = 24;
    const hours = (eh * 60 + em - (sh * 60 + sm)) / 60;
    if (hours > 0) return { start: hhmm(sh, sm), end: hhmm(eh % 24 === 0 && eh === 24 ? 23 : eh, eh === 24 ? 59 : em), hours, assumed: false };
  }
  const dur = t.match(/(\d+(?:\.\d+)?)\s*(hours|hrs|hr|h)\b/);
  if (dur) {
    const hours = Math.min(parseFloat(dur[1]), 14);
    const start = /morning/.test(t) ? 9 : /evening|night/.test(t) ? 17 : 12;
    return { start: hhmm(start), end: hhmm(Math.min(23, Math.round(start + hours))), hours, assumed: false };
  }
  if (/full day|whole day|all day/.test(t)) return { start: "10:00", end: "22:00", hours: 12, assumed: false };
  if (/morning/.test(t)) return { start: "08:00", end: "13:00", hours: 5, assumed: false };
  if (/afternoon/.test(t)) return { start: "13:00", end: "18:00", hours: 5, assumed: false };
  if (/evening|night/.test(t)) return { start: "17:00", end: "23:00", hours: 6, assumed: false };
  return { start: "11:00", end: "21:00", hours: 10, assumed: true };
}

export function createParsePreferencesTool(ctx: RunContext): AgentTool<typeof params> {
  return {
    name: "parse_preferences",
    label: "Understand preferences",
    description:
      "Always call this first. Turns the user's request (free text or JSON) into a typed profile: city, budget in INR, people, time window, mood, interests, constraints. It reports what is missing. If city or budget is missing, call ask_user next instead of planning.",
    parameters: params,
    execute: async (_id, p) => {
      const missing: string[] = [];
      const assumptions: string[] = [];
      const city = p.city?.trim();
      const hasFallbackData = !!city && !!canonicalCity(city);
      if (!city) missing.push("city");
      const budget = parseBudget(p.budget_text);
      if (!budget.amount) missing.push("budget");
      const people = p.people ?? 1;
      if (!p.people) assumptions.push("Planning for 1 person, since the group size wasn't given.");
      const window = parseWindow(p.available_time);
      if (window.assumed) assumptions.push("No time window given, so I assumed 11 AM to 9 PM.");
      const constraints = (p.constraints ?? []).map((c) => c.toLowerCase());
      const all = [p.raw_input, ...constraints].join(" ").toLowerCase();
      const diet = /\bjain\b/.test(all) ? "jain" : /\bvegan\b/.test(all) ? "vegan" : /\bveg(etarian)?\b|pure veg/.test(all) ? "vegetarian" : undefined;
      const crowd = p.crowd_preference ?? (/no crowd|avoid crowd|quiet|calm|peaceful/.test(all) ? "avoid_crowds" : /lively|party|buzz/.test(all) ? "lively" : "any");
      let budgetInr = budget.amount;
      if (budgetInr && budget.perPerson && people > 1) {
        assumptions.push(`Budget read as ₹${budgetInr} per person, so ₹${budgetInr * people} for the group.`);
        budgetInr = budgetInr * people;
      }
      const profile: Profile = {
        city,
        hasFallbackData,
        budgetInr,
        budgetIsPerPerson: budget.perPerson,
        people,
        window,
        mood: p.mood,
        interests: p.interests ?? [],
        constraints,
        diet,
        crowd,
        missing,
        assumptions,
      };
      ctx.profile = profile;
      const next = missing.length
        ? `Missing: ${missing.join(", ")}. Call ask_user with 1 or 2 short questions about only these. Do not plan yet.`
        : "Profile complete. Search for real places next.";
      return textResult(`${JSON.stringify(profile, null, 2)}\n\n${next}`, {
        summary: missing.length
          ? `Missing ${missing.join(" and ")}`
          : `${city}, ₹${budgetInr} for ${people}, ${window.start}–${window.end}${diet ? `, ${diet}` : ""}`,
        profile,
      });
    },
  };
}
