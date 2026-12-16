"use client";

import { renderMarkdown } from "@a2ui/markdown-it";
import { A2uiSurface, MarkdownContext } from "@a2ui/react";
import { MessageProcessor } from "@a2ui/web_core";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";
import { useMemo } from "react";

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

  if (!surface) {
    return (
      <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
        The plan came back but couldn't be drawn{error ? `: ${error}` : ""}.
      </p>
    );
  }
  return (
    <MarkdownContext.Provider value={renderMarkdown}>
      <div className="plan-surface">
        <A2uiSurface surface={surface} />
      </div>
    </MarkdownContext.Provider>
  );
}
