// Role: Deterministic span-anchored AutoFix and SPL optimization rewriter with unified diff generation.
import type { ValidationResult } from "../models/result.js";
import type { FieldLineageGraph } from "./lineage.js";
import { posFromOffset } from "../preprocess.js";

export interface AutoFixEdit {
  id: string;
  ruleCode: string;
  title: string;
  description: string;
  safe: boolean;
  startOffset: number;
  endOffset: number;
  originalText: string;
  replacement: string;
  line: number;
  column: number;
}

export interface DiffLine {
  kind: "context" | "remove" | "add";
  oldLine?: number;
  newLine?: number;
  text: string;
}

export interface AutoFixOutcome {
  originalSpl: string;
  fixedSpl: string;
  appliedIds: string[];
  skippedIds: string[];
  diff: DiffLine[];
}

function overlapsExisting(edits: AutoFixEdit[], start: number, end: number): boolean {
  return edits.some((e) => Math.max(e.startOffset, start) < Math.min(e.endOffset, end) || (e.startOffset === start && e.endOffset === end));
}

function insideExpandedMacro(result: ValidationResult, startOffset: number, endOffset: number): boolean {
  const exp = result.macroExpansion;
  if (!exp || !exp.didExpand) return false;
  return exp.expansions.some(
    (rec) => rec.status === "expanded" && startOffset >= rec.origStart && endOffset <= rec.origEnd,
  );
}

/**
 * Generate deterministic, non-overlapping span-anchored AutoFix edits for the original SPL query.
 */
export function suggestFixes(
  spl: string,
  result: ValidationResult,
  lineage?: FieldLineageGraph,
): AutoFixEdit[] {
  const edits: AutoFixEdit[] = [];
  let seq = 1;

  const pushEdit = (
    ruleCode: string,
    title: string,
    description: string,
    safe: boolean,
    startOffset: number,
    endOffset: number,
    replacement: string,
  ) => {
    if (startOffset < 0 || endOffset > spl.length || startOffset > endOffset) return;
    if (insideExpandedMacro(result, startOffset, endOffset)) return;
    if (overlapsExisting(edits, startOffset, endOffset)) return;
    const originalText = spl.slice(startOffset, endOffset);
    if (originalText === replacement) return;
    const p = posFromOffset(spl, startOffset);
    edits.push({
      id: `fix_${seq++}`,
      ruleCode,
      title,
      description,
      safe,
      startOffset,
      endOffset,
      originalText,
      replacement,
      line: p.line,
      column: p.column,
    });
  };

  // 1. Strip wrapping markdown ```spl ... ``` code fences (SPL052)
  const fenceMatch = /^\s*```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```\s*$/.exec(spl);
  if (fenceMatch) {
    pushEdit(
      "SPL052",
      "Strip markdown code fence",
      "Remove wrapping ```...``` markdown markers so the SPL runs directly in Splunk.",
      true,
      0,
      spl.length,
      fenceMatch[1]!,
    );
    return edits;
  }

  // 2. Missing pipe before command on newline (SPL012)
  for (const err of result.errors) {
    if (err.code === "SPL012") {
      const off = err.start.offset;
      if (off >= 0 && off <= spl.length) {
        pushEdit(
          "SPL012",
          "Insert missing pipe '|'",
          `Insert '| ' before '${spl.slice(off, Math.min(spl.length, err.end.offset + 1)).trim() || "command"}'.`,
          true,
          off,
          off,
          "| ",
        );
      }
    }
    // 3. Unclosed string literal (SPL004)
    if (err.code === "SPL004") {
      const quoteCh = spl[err.start.offset];
      if (quoteCh === '"' || quoteCh === "'") {
        const lineEnd = spl.indexOf("\n", err.start.offset);
        const insertAt = lineEnd === -1 ? spl.length : lineEnd;
        pushEdit(
          "SPL004",
          `Close unclosed ${quoteCh === '"' ? "double" : "single"} quote`,
          `Append closing ${quoteCh} at end of line.`,
          true,
          insertAt,
          insertAt,
          quoteCh,
        );
      }
    }
  }

  // 4. Lowercase boolean operators in base search segment (and/or/not -> AND/OR/NOT)
  const firstPipeIdx = findTopLevelPipe(spl);
  const searchHead = firstPipeIdx === -1 ? spl : spl.slice(0, firstPipeIdx);
  for (const m of searchHead.matchAll(/(?<=[\s)])(and|or|not)(?=[\s(])/g)) {
    const start = m.index!;
    if (isInsideQuotes(searchHead, start)) continue;
    const upper = m[1]!.toUpperCase();
    pushEdit(
      "SPL-BOOL",
      `Uppercase boolean '${m[1]}' -> '${upper}'`,
      "Splunk requires uppercase AND, OR, NOT boolean operators in search clauses.",
      true,
      start,
      start + m[1]!.length,
      upper,
    );
  }

  // 5. Merge consecutive `| eval a=... | eval b=...` into a single `| eval a=..., b=...` (BEST008)
  const ast = result.ast;
  if (ast && !result.macroExpansion?.didExpand) {
    for (let i = 0; i + 1 < ast.commands.length; i++) {
      const c1 = ast.commands[i]!;
      const c2 = ast.commands[i + 1]!;
      if (c1.name.toLowerCase() === "eval" && c2.name.toLowerCase() === "eval") {
        let betweenStart = c1.end.offset;
        while (betweenStart > c1.start.offset && /\s/.test(spl[betweenStart - 1] ?? "")) {
          betweenStart -= 1;
        }
        const c2NameEnd = c2.start.offset + c2.name.length;
        if (betweenStart <= c2NameEnd && c2NameEnd <= spl.length) {
          pushEdit(
            "BEST008",
            "Merge consecutive eval commands",
            "Combine adjacent '| eval' commands into one comma-separated eval stage.",
            true,
            betweenStart,
            c2NameEnd,
            ",",
          );
        }
      }
    }

    // 6. Add explicit `type=inner` to `| join` without `type=` (BEST002)
    for (const cmd of ast.commands) {
      const lower = cmd.name.toLowerCase();
      if (lower === "join" && !("type" in cmd.options)) {
        const afterJoin = cmd.start.offset + cmd.name.length;
        pushEdit(
          "BEST002",
          "Make join type explicit (type=inner)",
          "Add explicit 'type=inner' (Splunk default) so join drop behavior is visible to reviewers.",
          true,
          afterJoin,
          afterJoin,
          " type=inner",
        );
      }
      // 7. Replace `| table *` with explicit active fields when known from lineage (BEST007)
      if (lower === "table" && cmd.args.some((a) => a.value === "*") && lineage) {
        const prevStage = lineage.stages[Math.max(0, ast.commands.indexOf(cmd) - 1)];
        const explicitFields = (prevStage?.activeFields ?? []).filter((f) => f && f !== "*");
        if (explicitFields.length > 0 && explicitFields.length <= 12) {
          pushEdit(
            "BEST007",
            "Replace 'table *' with explicit fields",
            `List explicit upstream fields (${explicitFields.join(", ")}) instead of 'table *'.`,
            false,
            cmd.start.offset,
            Math.min(spl.length, cmd.end.offset + 1),
            `table ${explicitFields.join(" ")}`,
          );
        }
      }
      // 8. Suggest `sort 0 -_time` before `| dedup` when BEST001 warning triggered
      if (
        lower === "dedup" &&
        result.warnings.some((w) => w.code === "BEST001" && w.start.offset === cmd.start.offset)
      ) {
        const pipePos = spl.lastIndexOf("|", cmd.start.offset);
        if (pipePos >= 0) {
          pushEdit(
            "BEST001",
            "Sort before dedup for deterministic results",
            "Insert '| sort 0 -_time ' before dedup so the kept event is deterministic.",
            false,
            pipePos,
            pipePos,
            "| sort 0 -_time ",
          );
        }
      }
    }
  }

  return edits.sort((a, b) => a.startOffset - b.startOffset);
}

function findTopLevelPipe(spl: string): number {
  let inDouble = false;
  let inSingle = false;
  let bracketDepth = 0;
  for (let i = 0; i < spl.length; i++) {
    const ch = spl[i]!;
    if (ch === "\\" && (inDouble || inSingle)) {
      i += 1;
      continue;
    }
    if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (!inDouble && !inSingle) {
      if (ch === "[") bracketDepth += 1;
      else if (ch === "]" && bracketDepth > 0) bracketDepth -= 1;
      else if (ch === "|" && bracketDepth === 0) return i;
    }
  }
  return -1;
}

function isInsideQuotes(text: string, targetIndex: number): boolean {
  let inDouble = false;
  let inSingle = false;
  for (let i = 0; i < targetIndex && i < text.length; i++) {
    const ch = text[i]!;
    if (ch === "\\" && (inDouble || inSingle)) {
      i += 1;
      continue;
    }
    if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === "'" && !inDouble) inSingle = !inSingle;
  }
  return inDouble || inSingle;
}

export function applyFixes(
  spl: string,
  edits: readonly AutoFixEdit[],
  options?: { onlySafe?: boolean; selectedIds?: ReadonlySet<string> },
): AutoFixOutcome {
  const onlySafe = options?.onlySafe ?? false;
  const selectedIds = options?.selectedIds;

  const chosen: AutoFixEdit[] = [];
  const skippedIds: string[] = [];

  for (const edit of edits) {
    const allowedBySafe = !onlySafe || edit.safe;
    const allowedBySel = !selectedIds || selectedIds.has(edit.id);
    if (allowedBySafe && allowedBySel) chosen.push(edit);
    else skippedIds.push(edit.id);
  }

  // Apply non-overlapping edits from right to left so offsets stay valid
  const sortedDesc = [...chosen].sort((a, b) => b.startOffset - a.startOffset || b.endOffset - a.endOffset);
  let fixed = spl;
  const appliedIds: string[] = [];
  let minAppliedStart = Number.POSITIVE_INFINITY;

  for (const edit of sortedDesc) {
    if (edit.endOffset > minAppliedStart) {
      skippedIds.push(edit.id);
      continue;
    }
    fixed = fixed.slice(0, edit.startOffset) + edit.replacement + fixed.slice(edit.endOffset);
    minAppliedStart = edit.startOffset;
    appliedIds.push(edit.id);
  }

  appliedIds.reverse();
  return {
    originalSpl: spl,
    fixedSpl: fixed,
    appliedIds,
    skippedIds,
    diff: buildUnifiedDiff(spl, fixed),
  };
}

export function buildUnifiedDiff(original: string, fixed: string): DiffLine[] {
  const a = original.split(/\r?\n/);
  const b = fixed.split(/\r?\n/);
  const m = a.length;
  const n = b.length;

  // Classic LCS DP (queries are short, typically < 100 lines)
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? 1 + dp[i + 1]![j + 1]! : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ kind: "context", oldLine: i + 1, newLine: j + 1, text: a[i]! });
      i += 1;
      j += 1;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      out.push({ kind: "remove", oldLine: i + 1, text: a[i]! });
      i += 1;
    } else {
      out.push({ kind: "add", newLine: j + 1, text: b[j]! });
      j += 1;
    }
  }
  while (i < m) {
    out.push({ kind: "remove", oldLine: i + 1, text: a[i]! });
    i += 1;
  }
  while (j < n) {
    out.push({ kind: "add", newLine: j + 1, text: b[j]! });
    j += 1;
  }
  return out;
}
