"use client";

import { renderMarkdown } from "@a2ui/markdown-it";
import { A2uiSurface, MarkdownContext } from "@a2ui/react";
import { MessageProcessor } from "@a2ui/web_core";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";
import { useEffect, useMemo, useRef } from "react";

// Shown in place of a place photo that fails to load.
const BROKEN_IMAGE =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="340"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffecd2"/><stop offset="1" stop-color="#fcb69f"/></linearGradient></defs><rect width="600" height="340" fill="url(#g)"/></svg>',
  );

/** Renders the plan the agent sent as A2UI messages (createSurface + updateComponents). */
export function A2uiPlan({ surfaceId, messages }: { surfaceId: string; messages: unknown[] }) {
  const { surface, error } = useMemo(() => {
    try {
      const processor = new MessageProcessor([basicCatalog]);
      processor.processMessages(messages as Parameters<typeof processor.processMessages>[0]);
      return { surface: processor.model.surfacesMap.get(surfaceId), error: undefined };
    } catch (e) {
      return { surface: undefined, error: (e as Error).message };
    }
  }, [surfaceId, messages]);

  // Some sites block their photos from showing elsewhere: swap a broken one for a soft placeholder.
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onError = (e: Event) => {
      const img = e.target as HTMLImageElement;
      if (img?.tagName === "IMG" && img.src !== BROKEN_IMAGE) img.src = BROKEN_IMAGE;
    };
    el.addEventListener("error", onError, true);
    return () => el.removeEventListener("error", onError, true);
  }, []);

  if (!surface) {
    return (
      <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
        The plan came back but couldn't be drawn{error ? `: ${error}` : ""}.
      </p>
    );
  }
  return (
    <MarkdownContext.Provider value={renderMarkdown}>
      <div className="plan-surface" ref={ref}>
        <A2uiSurface surface={surface} />
      </div>
    </MarkdownContext.Provider>
  );
}
