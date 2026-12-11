// Role: Attach Splunk inline ```...``` comments to filter stages and top-level filter clauses.
import type { InlineComment } from "../preprocess.js";
import type { FilterNode } from "./filterTreeTypes.js";

export function findStageInlineComment(
  inlineComments: readonly InlineComment[],
  prevCmdEnd: number,
  stageStart: number,
): string | undefined {
  if (!inlineComments.length) return undefined;
  const text = inlineComments
    .filter((c) => c.startOffset >= prevCmdEnd && c.endOffset <= stageStart)
    .map((c) => c.text)
    .join(" · ");
  return text || undefined;
}

export function attachFilterClauseComments(
  root: FilterNode,
  stageStart: number,
  inlineComments: readonly InlineComment[],
): void {
  if (!inlineComments.length) return;
  const items = root.kind === "and" && root.children?.length ? root.children : [root];
  let prevEnd = stageStart;
  for (const ch of items) {
    const chStart = ch.start?.offset ?? prevEnd;
    const hits = inlineComments.filter((c) => c.startOffset >= prevEnd && c.endOffset <= chStart);
    if (hits.length) ch.comment = hits.map((h) => h.text).join(" · ");
    prevEnd = Math.max(prevEnd, (ch.end?.offset ?? chStart) + 1);
  }
}
