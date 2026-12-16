import { buildPrompt, previousPlan } from "../src/run.ts";
const plan = { title: "T", summary: "S", stops: [{ start: "12:00", end: "13:00", name: "Museo Camera", area: "DLF Phase 4", activity: "a", cost_inr: 400, why_it_fits: "w", tradeoff: "t", source_url: "https://x.example/m", diet_ok: true, crowd_level: "quiet", open_saturday: true, image_url: "https://img.example/a.jpg" }], travel_inr: 0, total_inr: 400, tradeoffs: [], data_source: "live" };
const msgs: any[] = [
  { id: "1", role: "user", parts: [{ type: "text", text: "Plan Gurugram" }] },
  { id: "2", role: "assistant", parts: [{ type: "data-a2ui", data: { surfaceId: "s", messages: [], plan, profile: { city: "Gurugram" } } }, { type: "text", text: "Here you go" }] },
  { id: "3", role: "user", parts: [{ type: "text", text: "show it as cards" }] },
];
const p = previousPlan(msgs);
console.log(p?.plan.stops.length === 1 && (p.profile as any).city === "Gurugram" ? "PREV OK" : "PREV FAIL");
const prompt = buildPrompt(msgs);
console.log(prompt.includes("follow-up") && prompt.includes("Museo Camera") && !prompt.includes("img.example") ? "PROMPT OK" : "PROMPT FAIL");
