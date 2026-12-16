// End-to-end check of the agent loop, tools, validation and A2UI output with a scripted (faux) model.
// Runs without any API keys: search falls back to the built-in list.
import { fauxProvider, fauxAssistantMessage, fauxToolCall, fauxText } from "@earendil-works/pi-ai/providers/faux";
import { models } from "../src/agent.ts";
import { runChat } from "../src/run.ts";
import { mapsUrl } from "../src/fallback-data.ts";

delete process.env.TAVILY_API_KEY;
const faux = fauxProvider();
models.setProvider(faux.provider);

const stop = (start: string, end: string, name: string, area: string, cost: number, crowd: "quiet" | "moderate" | "busy") => ({
  start, end, name, area, activity: "Visit", cost_inr: cost, why_it_fits: "Matches nature + food interests", tradeoff: "Approximate price",
  source_url: mapsUrl(name, "Gurugram"), diet_ok: true, crowd_level: crowd, open_saturday: true,
});
const badPlan = {
  title: "Green and easy Saturday", summary: "Nature first, food later.",
  stops: [stop("14:00", "16:00", "Aravalli Biodiversity Park", "MG Road / Sector 25", 0, "quiet"), stop("16:00", "18:00", "Museo Camera", "Sector 28", 600, "quiet")],
  travel_inr: 0, total_inr: 600, tradeoffs: ["Skipped Cyber Hub to keep it calm"], data_source: "builtin",
};
const goodPlan = {
  ...badPlan,
  stops: [
    stop("14:00", "16:00", "Aravalli Biodiversity Park", "MG Road / Sector 25", 0, "quiet"),
    stop("16:30", "18:00", "Museo Camera", "Sector 28", 600, "quiet"),
    stop("18:30", "20:30", "Galleria Market", "DLF Phase 4", 700, "moderate"),
  ],
  travel_inr: 500, total_inr: 1800 - 0,
  backup: { reason: "if it rains", stops: [{ start: "14:00", name: "Museo Camera", cost_inr: 600, why: "Indoors", source_url: mapsUrl("Museo Camera", "Gurugram") }] },
};
goodPlan.total_inr = 0 + 600 + 700 + 500; // 1800 > 1500 budget → first validate fails on budget too
const fixedPlan = { ...goodPlan, stops: [goodPlan.stops[0], goodPlan.stops[1], { ...goodPlan.stops[2], cost_inr: 300 }], total_inr: 1400 };

faux.setResponses([
  fauxAssistantMessage(fauxToolCall("parse_preferences", { raw_input: "Gurugram, 1500 for 2, 2pm to 9pm, veg, nature and food", city: "Gurugram", budget_text: "1500", people: 2, available_time: "2pm to 9pm", constraints: ["vegetarian"], interests: ["nature", "food"] }), { stopReason: "toolUse" }),
  fauxAssistantMessage(fauxToolCall("web_search", { query: "quiet vegetarian things to do Gurugram Saturday", city: "Gurugram" }), { stopReason: "toolUse" }),
  fauxAssistantMessage(fauxToolCall("show_plan", { plan: badPlan }), { stopReason: "toolUse" }), // should be blocked: not validated
  fauxAssistantMessage(fauxToolCall("validate_plan", { plan: badPlan }), { stopReason: "toolUse" }), // fails: no travel gap
  fauxAssistantMessage(fauxToolCall("estimate_cost", { stops: goodPlan.stops }), { stopReason: "toolUse" }),
  fauxAssistantMessage(fauxToolCall("validate_plan", { plan: goodPlan }), { stopReason: "toolUse" }), // fails: over budget
  fauxAssistantMessage(fauxToolCall("validate_plan", { plan: fixedPlan }), { stopReason: "toolUse" }), // passes
  fauxAssistantMessage(fauxToolCall("show_plan", { plan: fixedPlan }), { stopReason: "toolUse" }),
  fauxAssistantMessage(fauxText("Here's a calm, green Saturday that stays under ₹1,500.")),
]);

const stream = runChat([{ id: "1", role: "user", parts: [{ type: "text", text: "Gurugram, 1500 for 2, 2pm-9pm, veg, nature and food" }] }], "test-session", { model: faux.getModel() });
const reader = stream.getReader();
const seen: string[] = [];
let a2ui: any;
for (;;) {
  const { value, done } = await reader.read();
  if (done) break;
  const v = value as any;
  if (v.type === "tool-input-available") seen.push(`→ ${v.toolName}`);
  if (v.type === "tool-output-available") seen.push(`  ✓ ${v.output?.summary ?? ""}`);
  if (v.type === "tool-output-error") seen.push(`  ✗ ${v.errorText.slice(0, 120)}`);
  if (v.type === "data-a2ui") a2ui = v.data;
  if (v.type === "data-error") seen.push(`ERROR ${v.data.message}`);
  if (v.type === "text-delta") seen.push(`text: ${v.delta}`);
}
console.log(seen.join("\n"));
console.log("\nA2UI messages:", a2ui?.messages?.length, "components:", a2ui?.messages?.[1]?.updateComponents?.components?.length);
const texts = a2ui?.messages?.[1]?.updateComponents?.components?.filter((c: any) => c.component === "Text").map((c: any) => c.text);
console.log(texts?.join("\n"));
