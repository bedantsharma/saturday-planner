import { arr, bool, int, obj, opt, str } from "@earendil-works/pi-schema";
import { StringEnum } from "@earendil-works/pi-ai";

export const StopSchema = obj({
  start: str({ description: "Start time, 24h HH:MM" }),
  end: str({ description: "End time, 24h HH:MM" }),
  name: str({ description: "Exact name of the place or event, as found in a source" }),
  area: str({ description: "Neighbourhood or locality" }),
  activity: str({ description: "What to do there, one short line" }),
  cost_inr: int({ minimum: 0, description: "Expected cost for the whole group at this stop, in INR" }),
  why_it_fits: str({ description: "Why this suits the user's mood, interests and constraints, tied to what they said" }),
  tradeoff: str({ description: "The honest catch, e.g. 'busy after 7 PM', 'cash only', 'needs a cab'" }),
  source_url: str({ description: "URL of the search result or page this came from" }),
  diet_ok: bool({ description: "True if it meets the user's diet constraint (or there is none)" }),
  crowd_level: StringEnum(["quiet", "moderate", "busy"] as const, { description: "Expected crowd at that time on a Saturday" }),
  open_saturday: bool({ description: "True only if a source shows it is open at this time on Saturday" }),
  image_url: opt(str({ description: "A photo of this place: copy one URL exactly from the 'Images' list of web_search or the 'Image' line of fetch_page. Leave it out if none shows this place." })),
});

export const BackupStopSchema = obj({
  start: str({ description: "HH:MM" }),
  name: str(),
  cost_inr: int({ minimum: 0 }),
  why: str({ description: "Why this works as the backup" }),
  source_url: str(),
});

export const PlanSchema = obj({
  title: str({ description: "Short, friendly title for the day" }),
  summary: str({ description: "Two sentences on the shape of the day and why it suits them" }),
  stops: arr(StopSchema, { minItems: 2, maxItems: 7 }),
  travel_inr: int({ minimum: 0, description: "Travel cost between stops from estimate_cost" }),
  total_inr: int({ minimum: 0, description: "Stops plus travel, from estimate_cost" }),
  tradeoffs: arr(str(), { description: "1-3 trade-offs you made and why (e.g. picked the closer cafe over the famous one to save 40 minutes of travel)" }),
  backup: opt(
    obj({
      reason: str({ description: "When to use the backup, e.g. 'if it rains' or 'if you want to spend less'" }),
      stops: arr(BackupStopSchema, { minItems: 1, maxItems: 4 }),
    }),
  ),
  data_source: StringEnum(["live", "builtin", "mixed"] as const, { description: "live if all places came from web search/pages, builtin if from the built-in list" }),
});

export type Stop = {
  start: string; end: string; name: string; area: string; activity: string; cost_inr: number;
  why_it_fits: string; tradeoff: string; source_url: string; diet_ok: boolean;
  crowd_level: "quiet" | "moderate" | "busy"; open_saturday: boolean; image_url?: string;
};
export type Plan = {
  title: string; summary: string; stops: Stop[]; travel_inr: number; total_inr: number; tradeoffs: string[];
  backup?: { reason: string; stops: { start: string; name: string; cost_inr: number; why: string; source_url: string }[] };
  data_source: "live" | "builtin" | "mixed";
};
