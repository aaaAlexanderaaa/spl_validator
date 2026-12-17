// Role: Validate editor snapshots and half-open edits before committing a non-overlapping rewrite transaction.
import { editorFence, sourceTokens, type SourceToken } from "../fidelity.js";
import type { Position } from "../tokens.js";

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
  snapshotId?: string;
  verificationId?: string;
  anchor?: { before: string; after: string };
  expandedStart?: Position;
  expandedEnd?: Position;
}

export interface DiffLine {
  kind: "context" | "remove" | "add";
  oldLine?: number;
  newLine?: number;
  text: string;
}

type SkipReason = "unsafe" | "not-selected" | "bounds" | "stale" | "unverified" |
  "overlap" | "protected" | "duplicate" | "no-change";

export interface AutoFixOutcome {
  originalSpl: string;
  fixedSpl: string;
  appliedIds: string[];
  skippedIds: string[];
  skippedReasons?: { id: string; reason: SkipReason }[];
  diff: DiffLine[];
}

/** Deterministic revision fingerprint, not a credential or an authentication mechanism. */
export function revision(text: string): string {
  let left = 0x811c9dc5;
  let right = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    left = Math.imul(left ^ text.charCodeAt(i), 0x01000193);
    right = Math.imul(right ^ text.charCodeAt(text.length - i - 1), 0x85ebca6b);
  }
  return `v1:${text.length}:${left >>> 0}:${right >>> 0}`;
}

/** Bind a successful semantic check to this precise edit, even after JSON serialization. */
export function verifiedRevision(edit: AutoFixEdit): string {
  return revision(JSON.stringify([
    edit.snapshotId, edit.ruleCode, edit.startOffset, edit.endOffset, edit.originalText, edit.replacement,
  ]));
}

function boundary(spl: string, offset: number): boolean {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > spl.length) return false;
  const a = spl.charCodeAt(offset - 1);
  const b = spl.charCodeAt(offset);
  return !((a >= 0xd800 && a <= 0xdbff && b >= 0xdc00 && b <= 0xdfff) || (a === 13 && b === 10));
}

export function insertionAnchor(spl: string, offset: number): NonNullable<AutoFixEdit["anchor"]> {
  const left = Math.max(0, offset - 16), right = Math.min(spl.length, offset + 16);
  return {
    before: spl.slice(boundary(spl, left) ? left : left - 1, offset),
    after: spl.slice(offset, boundary(spl, right) ? right : right + 1),
  };
}

export function guardedTokens(spl: string): SourceToken[] {
  const [start, end] = editorFence(spl)?.body ?? [0, spl.length];
  const tokens: SourceToken[] = [];
  for (const t of sourceTokens(spl, start, end)) {
    if (t.kind !== "symbol" && t.kind !== "word" && t.kind !== "space") tokens.push(t);
  }
  return tokens;
}

export function touchesProtected(
  spl: string, edit: AutoFixEdit, guarded: readonly SourceToken[],
): boolean {
  const { startOffset: start, endOffset: end } = edit;
  if (edit.ruleCode === "SPL052") {
    const fence = editorFence(spl);
    return !fence || start !== 0 || end !== spl.length ||
      edit.replacement !== spl.slice(...fence.body) || guarded.some((t) => t.kind === "macro");
  }
  let lo = 0, hi = guarded.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (guarded[mid]!.end <= start) lo = mid + 1;
    else hi = mid;
  }
  return lo < guarded.length && guarded[lo]!.start < end;
}

export function overlaps(a: AutoFixEdit, b: AutoFixEdit): boolean {
  if (a.startOffset === a.endOffset) return b.startOffset <= a.startOffset && a.startOffset <= b.endOffset;
  if (b.startOffset === b.endOffset) return a.startOffset <= b.startOffset && b.startOffset <= a.endOffset;
  return a.startOffset < b.endOffset && b.startOffset < a.endOffset;
}

function invalidReason(
  spl: string, edit: AutoFixEdit, snapshot: string, guarded: readonly SourceToken[],
): SkipReason | undefined {
  const { startOffset: start, endOffset: end } = edit;
  if (!boundary(spl, start) || !boundary(spl, end) || start > end || typeof edit.replacement !== "string") return "bounds";
  // The Unicode flag makes a valid surrogate pair atomic; only an unpaired half matches.
  if (/[\uD800-\uDFFF]/u.test(edit.replacement)) return "bounds";
  if (edit.snapshotId !== undefined && edit.snapshotId !== snapshot) return "stale";
  if (edit.originalText !== spl.slice(start, end)) return "stale";
  if (edit.originalText === edit.replacement) return "no-change";
  if (start === end) {
    const anchor = insertionAnchor(spl, start);
    if (!edit.snapshotId || anchor.before !== edit.anchor?.before || anchor.after !== edit.anchor.after) return "stale";
  }
  if (touchesProtected(spl, edit, guarded)) return "protected";
  if (edit.safe && (!edit.snapshotId || edit.verificationId !== verifiedRevision(edit))) return "unverified";
  return undefined;
}

/** Edits are sorted and disjoint. Copy original slices so no earlier offset is affected by any edit. */
export function rewrite(spl: string, edits: readonly AutoFixEdit[]): string {
  let text = "", cursor = 0;
  for (const edit of edits) {
    text += spl.slice(cursor, edit.startOffset) + edit.replacement;
    cursor = edit.endOffset;
  }
  return text + spl.slice(cursor);
}

export function applyFixes(
  spl: string,
  edits: readonly AutoFixEdit[],
  options?: { onlySafe?: boolean; selectedIds?: ReadonlySet<string> },
): AutoFixOutcome {
  const snapshot = revision(spl);
  const guarded = guardedTokens(spl);
  const skippedReasons: NonNullable<AutoFixOutcome["skippedReasons"]> = [];
  const accepted: AutoFixEdit[] = [];
  const ids = new Set<string>();
  const duplicates = new Set<string>();
  for (const { id } of edits) {
    if (ids.has(id)) duplicates.add(id);
    ids.add(id);
  }
  for (const edit of edits) {
    const reason =
      options?.selectedIds && !options.selectedIds.has(edit.id) ? "not-selected" :
      options?.onlySafe && edit.safe !== true ? "unsafe" :
      duplicates.has(edit.id) ? "duplicate" : invalidReason(spl, edit, snapshot, guarded);
    if (reason) skippedReasons.push({ id: edit.id, reason });
    else accepted.push(edit);
  }
  accepted.sort((a, b) => a.startOffset - b.startOffset || a.endOffset - b.endOffset);

  // Reject both sides of an ambiguous overlap, rather than arbitrarily trusting array order.
  const conflict = new Set<AutoFixEdit>();
  let furthest: AutoFixEdit | undefined;
  for (const edit of accepted) {
    if (furthest && overlaps(furthest, edit)) {
      conflict.add(furthest);
      conflict.add(edit);
    }
    if (!furthest || edit.endOffset >= furthest.endOffset) furthest = edit;
  }
  const chosen = accepted.filter((edit) => {
    if (!conflict.has(edit)) return true;
    skippedReasons.push({ id: edit.id, reason: "overlap" });
    return false;
  });
  const fixedSpl = rewrite(spl, chosen);
  return {
    originalSpl: spl, fixedSpl, appliedIds: chosen.map((e) => e.id),
    skippedIds: skippedReasons.map((e) => e.id), skippedReasons, diff: buildUnifiedDiff(spl, fixedSpl),
  };
}

export function buildUnifiedDiff(original: string, fixed: string): DiffLine[] {
  const a = original.split(/\r?\n/);
  const b = fixed.split(/\r?\n/);
  const out: DiffLine[] = [];
  let first = 0;
  let m = a.length, n = b.length;
  while (first < m && first < n && a[first] === b[first]) {
    out.push({ kind: "context", oldLine: first + 1, newLine: first + 1, text: a[first]! });
    first++;
  }
  while (m > first && n > first && a[m - 1] === b[n - 1]) {
    m--;
    n--;
  }
  const rows = m - first, cols = n - first;
  // A large changed block still gets a complete diff, without a quadratic allocation.
  const dp = rows && cols && rows * cols <= 250_000
    ? Array.from({ length: rows + 1 }, () => new Uint32Array(cols + 1)) : undefined;
  if (dp) {
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = cols - 1; j >= 0; j--) {
        dp[i]![j] = a[first + i] === b[first + j]
          ? 1 + dp[i + 1]![j + 1]! : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
      }
    }
  }
  let i = first, j = first;
  while (i < m || j < n) {
    if (i < m && j < n && a[i] === b[j]) {
      out.push({ kind: "context", oldLine: i + 1, newLine: j + 1, text: a[i]! });
      i++;
      j++;
    } else if (i < m && (j === n || !dp || dp[i - first + 1]![j - first]! >= dp[i - first]![j - first + 1]!)) {
      out.push({ kind: "remove", oldLine: i + 1, text: a[i++]! });
    } else {
      out.push({ kind: "add", newLine: j + 1, text: b[j++]! });
    }
  }
  while (i < a.length) {
    out.push({ kind: "context", oldLine: i + 1, newLine: j + 1, text: a[i]! });
    i++;
    j++;
  }
  return out;
}
