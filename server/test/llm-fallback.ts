// Checks that a rate-limited model call moves to the fallback model and stays there.
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import { createRunStreamFn } from "../src/llm.ts";

process.env.MODEL_FALLBACKS = "backup-model";
const calls: string[] = [];
const msg = (model: string, extra: Record<string, unknown>) => ({ role: "assistant", content: [], model, timestamp: Date.now(), usage: {}, ...extra }) as any;
const fake = async (model: any) => {
  calls.push(model.id);
  const s = createAssistantMessageEventStream();
  queueMicrotask(() => {
    if (model.id === "main") s.push({ type: "error", reason: "error", error: msg("main", { stopReason: "error", errorMessage: '{"code":429,"status":"RESOURCE_EXHAUSTED"}' }) } as any);
    else s.push({ type: "done", reason: "stop", message: msg(model.id, { stopReason: "stop" }) } as any);
  });
  return s;
};
const fn = createRunStreamFn(fake as any, (id) => ({ id }) as any, (m) => console.log("log:", m));
for (let i = 0; i < 2; i++) {
  const s = await fn({ id: "main" } as any, {} as any, {});
  const r = await (s as any).result();
  console.log("result model", r.model, r.stopReason);
}
const ok = calls.join(",") === "main,backup-model,backup-model";
console.log(ok ? "FALLBACK OK" : `FALLBACK FAIL ${calls.join(",")}`);
process.exit(ok ? 0 : 1);
