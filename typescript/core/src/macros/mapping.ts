// Role: Resolve half-open expanded spans to original UTF-16 positions, retaining macro and argument provenance.
import type { ValidationIssue } from "../models/result.js";
import { posFromOffset } from "../preprocess.js";
import type { Position } from "../tokens.js";
import type { MacroExpansionResult } from "./expander.js";

export interface SourceSpanMapping {
  expandedStart: number;
  expandedEnd: number;
  origStart: number;
  origEnd: number;
  macroId?: string;
  origin?: "direct" | "definition" | "argument" | "unresolved";
  /** An exact actual-argument slice, when known. origStart/origEnd still cover the enclosing call. */
  argument?: { name: string; start: number; end: number };
}

/** Start offsets belong to the segment on the right; exclusive ends belong to the left. */
function segmentAt(spanMap: readonly SourceSpanMapping[], offset: number, isEnd: boolean) {
  let lo = 0;
  let hi = spanMap.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const right = spanMap[mid]!.expandedEnd;
    if (right < offset || (!isEnd && right === offset)) lo = mid + 1;
    else hi = mid;
  }
  return spanMap[lo];
}

export function remapExpandedOffset(
  spanMap: readonly SourceSpanMapping[],
  originalSpl: string,
  expandedOffset: number,
  isEnd = false,
  positionAt: (offset: number) => Position = (off) => posFromOffset(originalSpl, off),
): Position {
  if (!spanMap.length) return positionAt(expandedOffset);
  if (expandedOffset < 0 || (isEnd && expandedOffset === 0)) return positionAt(0);
  const seg = segmentAt(spanMap, expandedOffset, isEnd);
  if (!seg) return positionAt(originalSpl.length);
  if (expandedOffset < seg.expandedStart) return positionAt(seg.origStart);
  if ((!seg.macroId || seg.origin === "direct") && seg.expandedEnd - seg.expandedStart === seg.origEnd - seg.origStart) {
    return positionAt(seg.origStart + expandedOffset - seg.expandedStart);
  }
  // Named arguments can be reordered or repeated; two endpoints must not produce an inverted span.
  return positionAt(isEnd ? seg.origEnd : seg.origStart);
}

export function remapIssueToOriginal(issue: ValidationIssue, expansion: MacroExpansionResult): ValidationIssue {
  if (!expansion.didExpand) return issue;
  const { spanMap, originalSpl } = expansion;
  const expandedStart = issue.expandedStart ?? issue.start;
  const expandedEnd = issue.expandedEnd ?? issue.end;
  const start = remapExpandedOffset(spanMap, originalSpl, expandedStart.offset);
  const end = expandedStart.offset === expandedEnd.offset
    ? start : remapExpandedOffset(spanMap, originalSpl, expandedEnd.offset, true);
  return { ...issue, expandedStart, expandedEnd, start, end };
}
