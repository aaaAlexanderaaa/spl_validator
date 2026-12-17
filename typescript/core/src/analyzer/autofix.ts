// Role: Suggest direct source edits; certify only whitelisted rewrites that survive full-context revalidation.
import type { ValidationResult } from "../models/result.js";
import { editorFence, positionIndex, sourceTokens, type Span } from "../fidelity.js";
import { validate, type ValidateOptions } from "../validate.js";
import type { FieldLineageGraph } from "./lineageTypes.js";
import { canVerify, equivalent, pureEval } from "./autofixProof.js";
import {
  guardedTokens, insertionAnchor, overlaps, revision, rewrite, touchesProtected, verifiedRevision, type AutoFixEdit,
} from "./autofixTransaction.js";

export type { AutoFixEdit, AutoFixOutcome, DiffLine } from "./autofixTransaction.js";
export { applyFixes, buildUnifiedDiff } from "./autofixTransaction.js";

/** A candidate command must exist verbatim in one direct segment, not just have mappable endpoints. */
function directSpan(result: ValidationResult, start: number, end: number): Span | undefined {
  const expansion = result.macroExpansion;
  if (!expansion?.didExpand) return [start, end];
  for (const seg of expansion.spanMap) {
    if (seg.macroId || seg.expandedStart > start || seg.expandedEnd < end) continue;
    const delta = seg.origStart - seg.expandedStart;
    if (seg.origEnd - seg.expandedEnd === delta) return [start + delta, end + delta];
  }
  return undefined;
}

function candidates(spl: string, result: ValidationResult, lineage?: FieldLineageGraph): AutoFixEdit[] {
  const edits: AutoFixEdit[] = [];
  if (result.spl !== spl) return edits;
  const snapshotId = revision(spl);
  const position = positionIndex(spl);
  const expansion = result.macroExpansion;
  const expanded = expansion?.didExpand ? positionIndex(expansion.expandedSpl) : undefined;
  const guarded = guardedTokens(spl);

  function add(
    ruleCode: string, title: string, description: string, safe: boolean,
    startOffset: number, endOffset: number, replacement: string,
  ): void {
    if (startOffset < 0 || startOffset > endOffset || endOffset > spl.length) return;
    const originalText = spl.slice(startOffset, endOffset);
    if (originalText === replacement) return;
    const { line, column } = position(startOffset);
    const edit: AutoFixEdit = {
      id: "fix_" + (edits.length + 1), ruleCode, title, description, safe, startOffset, endOffset,
      originalText, replacement, line, column, snapshotId,
      ...(startOffset === endOffset ? { anchor: insertionAnchor(spl, startOffset) } : {}),
    };
    if (expanded && expansion) {
      const direct = expansion.spanMap.find((seg) => !seg.macroId &&
        seg.origStart <= startOffset && seg.origEnd >= endOffset);
      if (!direct) return;
      const delta = direct.expandedStart - direct.origStart;
      edit.expandedStart = expanded(startOffset + delta);
      edit.expandedEnd = expanded(endOffset + delta);
    }
    if (touchesProtected(spl, edit, guarded) || edits.some((e) => overlaps(e, edit))) return;
    edits.push(edit);
  }

  const fence = editorFence(spl);
  if (fence) {
    const body = spl.slice(...fence.body);
    const explicit = fence.language === "spl" && !/^[ \t]*```[ \t]*\r?$/m.test(body);
    add("SPL052", "Strip markdown code fence", "Remove only the outer editor markers.",
      explicit, 0, spl.length, body);
    return edits;
  }

  for (const issue of result.issues) {
    const off = issue.start.offset;
    if (issue.code === "SPL012") {
      add("SPL012", "Insert a pipe before this word", "Check whether the word is a command or a search term.",
        false, off, off, "| ");
    } else if (issue.code === "SPL004") {
      const token = guarded.find((t) => t.start === off && !t.closed && (t.kind === "double" || t.kind === "single"));
      if (token) {
        add("SPL004", "Close this quote", "Check the intended end of the string before inserting a quote.",
          false, token.end, token.end, spl[off]!);
      }
    }
  }

  // Lowercase words are legal search terms. Changing one to an operator always requires review.
  const commands = result.ast?.commands ?? [];
  if (commands[0]?.name.toLowerCase() === "search") {
    for (const token of sourceTokens(spl)) {
      const { start, end, kind } = token;
      if (spl[start] === "|" && !token.brackets) break;
      if (kind !== "word" || token.brackets || !/[\s)]/.test(spl[start - 1] ?? "") ||
        !/[\s(]/.test(spl[end] ?? "")) continue;
      const word = spl.slice(start, end);
      if (/^(and|or|not)$/.test(word)) {
        add("SPL-BOOL", `Use ${word.toUpperCase()} as a boolean operator`,
          "This replaces a literal search term and can change the matching events.",
          false, start, end, word.toUpperCase());
      }
    }
  }

  for (const [index, cmd] of commands.entries()) {
    const name = cmd.name.toLowerCase();
    const span = directSpan(result, cmd.start.offset, cmd.end.offset);
    if (!span) continue;
    const [start, end] = span;
    const raw = spl.slice(start, end);
    const next = commands[index + 1];
    if (name === "eval" && next?.name.toLowerCase() === "eval") {
      const pair = directSpan(result, cmd.start.offset, next.end.offset);
      if (!pair || !pureEval(cmd) || !pureEval(next)) continue;
      const until = start + next.start.offset - cmd.start.offset + next.name.length;
      if (!/^\s*\|\s*eval$/i.test(spl.slice(end, until))) continue;
      if (guarded.some((t) => t.start < pair[1] && t.end > start &&
          ["macro", "comment", "dashboard"].includes(t.kind))) continue;
      add("BEST008", "Merge consecutive eval commands",
        "Preserve the left-to-right assignment sequence in a single eval.", true, end, until, ",");
    } else if (name === "join" && !Object.keys(cmd.options).some((key) => key.toLowerCase() === "type")) {
      const prefix = raw.slice(0, cmd.subsearch ? cmd.subsearch.start.offset - cmd.start.offset : raw.length);
      if (/\btype\b|[$`]/i.test(prefix)) continue;
      const at = start + cmd.name.length;
      add("BEST002", "Make the default join type explicit",
        "Use type=inner to document the default handling of unmatched events.",
        !!cmd.subsearch?.pipeline?.commands.length && /^join\s/i.test(raw), at, at, " type=inner");
    } else if (name === "table" && /^table\s+\*$/i.test(raw) && index > 0) {
      const fields = lineage?.stages[index - 1]?.activeFields.filter((f) => f && f !== "*") ?? [];
      if (fields.length && fields.length <= 12 && fields.every((f) => /^[A-Za-z_][\w.:{}]*$/.test(f))) {
        add("BEST007", "Replace the table wildcard with known fields",
          "Check for additional runtime fields before restricting the projection.",
          false, end - 1, end, fields.join(" "));
      }
    } else if (name === "dedup" && result.warnings.some((w) => w.code === "BEST001" && w.start.offset === start)) {
      add("BEST001", "Sort before dedup", "Review which event should be retained for each key.",
        false, start, start, "sort 0 -_time | ");
    }
  }
  return edits.sort((a, b) => a.startOffset - b.startOffset);
}

export function suggestFixes(
  spl: string,
  result: ValidationResult,
  lineage: FieldLineageGraph | undefined = result.lineage,
  options?: ValidateOptions,
): AutoFixEdit[] {
  const edits = candidates(spl, result, lineage);
  const batch = edits.filter((edit) => edit.safe);
  if (!batch.length) return edits;
  let verified = false;
  if (canVerify(result)) {
    const fixed = rewrite(spl, batch);
    const after = validate(fixed, { ...options, skipFixes: true });
    verified = equivalent(result, after) && !candidates(fixed, after, after.lineage).some((edit) => edit.safe);
  }
  for (const edit of batch) {
    edit.safe = verified;
    if (verified) edit.verificationId = verifiedRevision(edit);
  }
  return edits;
}
