import { models } from "../src/agent.ts";
const streamSimple = models.streamSimple.bind(models);
import { createRunStreamFn } from "../src/llm.ts";
const flash = models.getModel("google-vertex", "gemini-3.5-flash") as any;
let body = "";
const fakeFetch = async (url: any, init: any) => { body = String(init?.body ?? ""); return new Response('{"error":{"code":400,"message":"stop"}}', { status: 400 }); };
const fn = createRunStreamFn(streamSimple as any, () => undefined, console.log);
const ctx: any = { messages: [
  { role: "system", content: "sys", toolsAdded: [{ name: "parse_preferences", description: "d", parameters: { type: "object", properties: {} } }], timestamp: 1 },
  { role: "user", content: "plan", timestamp: 2 },
  { role: "assistant", content: [{ type: "toolCall", id: "c1", name: "parse_preferences", arguments: {}, thoughtSignature: "QUJDRA==" }], api: "google-vertex", provider: "google-vertex", model: "gemini-4-hydrogen", usage: {}, stopReason: "toolUse", timestamp: 3 },
  { role: "toolResult", toolCallId: "c1", toolName: "parse_preferences", content: [{ type: "text", text: "ok" }], isError: false, timestamp: 4 },
]};
const s = await fn(flash, ctx, { apiKey: "x", fetch: fakeFetch as any, maxRetries: 0 } as any);
for await (const e of s as any) { if (e.type === "error" || e.type === "done") break; }
if (!body.includes("skip_thought_signature_validator")) { console.error("SIG MISSING"); process.exit(1); }
console.log(body.includes("skip_thought_signature_validator") ? "SIG FILLED" : "SIG MISSING", body.slice(0, 400));
