// Builds A2UI 1.0 messages for a plan from a fixed card template.
// The model never writes UI: it fills typed plan data and the server turns it into components.
import type { Plan } from "./plan-schema.ts";

export const CATALOG_ID = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

type Component = Record<string, unknown> & { id: string; component: string };

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const t12 = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  if (Number.isNaN(h)) return hhmm;
  const mer = h >= 12 ? "PM" : "AM";
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m || 0).padStart(2, "0")} ${mer}`;
};

export function planToA2ui(plan: Plan, opts: { surfaceId: string; budgetInr?: number; people: number; warnings?: string[] }) {
  const c: Component[] = [];
  const text = (id: string, value: string, variant: "body" | "caption" = "body") => {
    c.push({ id, component: "Text", text: value, variant });
    return id;
  };
  const linkButton = (id: string, label: string, url: string) => {
    text(`${id}_t`, label, "caption");
    c.push({ id, component: "Button", child: `${id}_t`, variant: "borderless", action: { functionCall: { "@call": "openUrl", args: { url } } } });
    return id;
  };

  const rootChildren: string[] = [];

  // Header
  text("h_title", `### ${plan.title}`);
  text("h_summary", plan.summary);
  c.push({ id: "header", component: "Column", children: ["h_title", "h_summary"] });
  rootChildren.push("header");

  // One card per stop
  plan.stops.forEach((s, i) => {
    const p = `s${i}`;
    text(`${p}_time`, `**${t12(s.start)} – ${t12(s.end)}**`);
    text(`${p}_cost`, s.cost_inr === 0 ? "Free" : inr(s.cost_inr));
    c.push({ id: `${p}_top`, component: "Row", children: [`${p}_time`, `${p}_cost`], justify: "spaceBetween" });
    text(`${p}_name`, `**${s.name}** · ${s.area}`);
    text(`${p}_act`, s.activity);
    text(`${p}_why`, `Why it fits: ${s.why_it_fits}`);
    text(`${p}_trade`, `Trade-off: ${s.tradeoff} · Crowd: ${s.crowd_level}`, "caption");
    linkButton(`${p}_src`, "Source ↗", s.source_url);
    c.push({ id: `${p}_col`, component: "Column", children: [`${p}_top`, `${p}_name`, `${p}_act`, `${p}_why`, `${p}_trade`, `${p}_src`] });
    c.push({ id: `${p}_card`, component: "Card", child: `${p}_col` });
    rootChildren.push(`${p}_card`);
  });

  // Summary card: total against budget
  const budget = opts.budgetInr;
  const left = budget !== undefined ? budget - plan.total_inr : undefined;
  text("sum_title", "**Total for the day**");
  text(
    "sum_total",
    `${inr(plan.total_inr)}${budget !== undefined ? ` of ${inr(budget)} budget` : ""} for ${opts.people} ${opts.people === 1 ? "person" : "people"} (includes ${inr(plan.travel_inr)} travel)`,
  );
  const sumChildren = ["sum_title", "sum_total"];
  if (left !== undefined) sumChildren.push(text("sum_left", left >= 0 ? `${inr(left)} to spare` : `${inr(-left)} over budget`, "caption"));
  if (plan.tradeoffs.length) {
    sumChildren.push(text("sum_trade", `Trade-offs: ${plan.tradeoffs.join(" · ")}`, "caption"));
  }
  if (plan.data_source !== "live") {
    sumChildren.push(text("sum_src", "Some places come from a built-in list because live search was unavailable. Prices and hours are approximate, so check before you go.", "caption"));
  }
  for (const [i, w] of (opts.warnings ?? []).entries()) sumChildren.push(text(`sum_w${i}`, `Note: ${w}`, "caption"));
  c.push({ id: "sum_col", component: "Column", children: sumChildren });
  c.push({ id: "sum_card", component: "Card", child: "sum_col" });
  rootChildren.push("sum_card");

  // Backup plan
  if (plan.backup?.stops.length) {
    text("bk_title", `**Backup plan** (${plan.backup.reason})`);
    const bkChildren = ["bk_title"];
    plan.backup.stops.forEach((b, i) => {
      text(`bk${i}`, `${t12(b.start)} · **${b.name}** · ${b.cost_inr === 0 ? "Free" : inr(b.cost_inr)}: ${b.why}`);
      bkChildren.push(`bk${i}`);
      bkChildren.push(linkButton(`bk${i}_src`, "Source ↗", b.source_url));
    });
    c.push({ id: "bk_col", component: "Column", children: bkChildren });
    c.push({ id: "bk_card", component: "Card", child: "bk_col" });
    rootChildren.push("bk_card");
  }

  c.push({ id: "root", component: "Column", children: rootChildren });

  return [
    { version: "1.0", createSurface: { surfaceId: opts.surfaceId, catalogId: CATALOG_ID } },
    { version: "1.0", updateComponents: { surfaceId: opts.surfaceId, components: c } },
  ];
}
