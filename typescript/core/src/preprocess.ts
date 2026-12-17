// Role: Preserve SPL source coordinates while masking only editor fences, inline comments and opaque map values.
import { editorFence, maskRanges, positionIndex, scanSource, type Span } from "./fidelity.js";
import { addError, addWarning, type ValidationResult } from "./models/result.js";
import type { Registry } from "./registry.js";
import type { Position } from "./tokens.js";

export function posFromOffset(text: string, offset: number): Position {
  offset = Math.max(0, Math.min(offset, text.length));
  let line = 1;
  let start = 0;
  for (let nl = text.indexOf("\n"); nl >= 0 && nl < offset; nl = text.indexOf("\n", start)) {
    line++;
    start = nl + 1;
  }
  return { line, column: offset - start + 1, offset };
}

export interface InlineComment {
  text: string;
  startOffset: number;
  endOffset: number;
}

export function extractInlineComments(text: string, spans: readonly Span[]): InlineComment[] {
  const out: InlineComment[] = [];
  for (const [start, end] of spans) {
    const inner = text.slice(start + 3, end - 3).trim();
    if (inner) out.push({ text: inner, startOffset: start, endOffset: end });
  }
  return out;
}

// Compatibility wrappers for direct consumers; prepareSource scans both regions together.
export function maskMapSearchStringPayloads(text: string): [string, Span[], boolean] {
  const { mapPayloads, unclosedMap } = scanSource(text);
  return [maskRanges(text, mapPayloads), mapPayloads, unclosedMap];
}

export function maskMarkdownTripleBackticks(text: string): [string, Span[], boolean, number] {
  const { comments, unclosedComment } = scanSource(text, false);
  return [maskRanges(text, comments), comments, unclosedComment !== undefined, unclosedComment ?? -1];
}

export function prepareSource(workingSpl: string, result: ValidationResult, registry?: Registry): {
  splMasked: string;
  inlineComments: InlineComment[];
  fatal: boolean;
} {
  // A macro may produce a multiline comment, but not an editor wrapper.
  const editor = !result.macroExpansion?.didExpand || !!editorFence(result.spl);
  const { fence, comments, mapPayloads, unclosedComment } = scanSource(workingSpl, editor);
  const position = positionIndex(workingSpl);
  const spans = [...comments, ...mapPayloads];
  const [bodyStart, bodyEnd] = fence?.body ?? [0, workingSpl.length];
  if (fence) {
    spans.push([0, bodyStart], [bodyEnd, workingSpl.length]);
    addWarning(
      result, "SPL052", "Wrapping markdown fence ```...``` detected (not SPL syntax)",
      position(0), position(workingSpl.length),
      "Remove the wrapping markdown markers before running in Splunk.",
      { reasonId: "source.editorFence", params: { language: fence.language } },
    );
  }

  const splMasked = maskRanges(workingSpl, spans);
  const inlineComments = extractInlineComments(workingSpl, comments);
  if (unclosedComment !== undefined) {
    addError(
      result, "SPL011", "Unclosed ``` comment or fence (expected closing ```)",
      position(unclosedComment), position(unclosedComment + 3),
      "Close the comment or remove the opening marker.", { reasonId: "source.unclosedComment" },
    );
    return { splMasked, inlineComments, fatal: true };
  }

  let leadingEnd = bodyStart;
  for (const [start, end] of comments) {
    if (/\S/.test(workingSpl.slice(leadingEnd, start))) break;
    leadingEnd = end;
  }
  if (leadingEnd > bodyStart) {
    const generator = /^\s*\|\s*([a-z][a-z0-9_]*)\b/i.exec(splMasked.slice(leadingEnd))?.[1]?.toLowerCase();
    if (generator && (!registry || registry.isGeneratingCommand(generator))) {
      addWarning(
        result, "SPL052", "Inline comment before a leading generating command may fail or alter search results",
        position(comments[0]![0]), position(leadingEnd),
        "Move the comment after the leading generating command.",
        { reasonId: "source.leadingComment", params: { command: generator } },
      );
    }
  }
  for (const [start, end] of mapPayloads) {
    addWarning(
      result, "SPL054", 'Ignoring inner SPL in map search="..." strings (opaque for validation)',
      position(start), position(end),
      "Validate the mapped search separately.",
      { reasonId: "source.mapPayload", params: { command: "map" } },
    );
  }
  return { splMasked, inlineComments, fatal: false };
}
