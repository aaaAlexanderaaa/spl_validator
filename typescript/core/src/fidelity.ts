// Role: Lossless UTF-16 boundaries shared by the lexer, masking, macro binding and editor rewrites.
import type { Position } from "./tokens.js";

export type Span = [start: number, end: number];
export interface EditorFence {
  language: string;
  body: Span;
}

/** Wrapper recognition belongs at the document edge, not in macro bodies or individual SPL commands. */
export function editorFence(text: string): EditorFence | undefined {
  const head = /^\s*```([a-zA-Z0-9_-]*)[ \t]*\r?\n/.exec(text);
  if (!head) return undefined;
  const end = text.trimEnd().length;
  if (!text.startsWith("```", end - 3)) return undefined;
  const newline = text.lastIndexOf("\n", end - 4);
  if (newline < head[0].length - 1 || !/^[ \t]*$/.test(text.slice(newline + 1, end - 3))) return undefined;
  return {
    language: head[1]!.toLowerCase(),
    body: [head[0].length, Math.max(head[0].length, newline - (text[newline - 1] === "\r" ? 1 : 0))],
  };
}

/** Closed or not, end is the first offset outside the token. A raw newline ends a single-quoted field. */
export function readDelimited(text: string, start: number, stop = text.length): { end: number; closed: boolean } {
  const delimiter = text[start];
  if (delimiter === "`" && text.startsWith("```", start)) {
    const close = text.indexOf("```", start + 3);
    return close >= 0 && close + 3 <= stop ? { end: close + 3, closed: true } : { end: stop, closed: false };
  }
  let quote = delimiter === "`" ? "" : delimiter;
  // Each nested backtick call in an argument has its own parentheses, not the outer call's.
  const calls: number[] = [0];
  let i = start + 1;
  while (i < stop) {
    const ch = text[i]!;
    if (ch === "\\") {
      i = Math.min(stop, i + 2);
      continue;
    }
    if (quote) {
      if (quote === "'" && ch === "\n") return { end: i, closed: false };
      if (ch === quote) {
        if (delimiter !== "`") return { end: i + 1, closed: true };
        quote = "";
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "(") {
      calls[calls.length - 1] += 1;
    } else if (ch === ")" && calls[calls.length - 1]! > 0) {
      calls[calls.length - 1] -= 1;
    } else if (ch === "`") {
      if (calls[calls.length - 1]! > 0) {
        if (text.startsWith("```", i)) {
          const comment = readDelimited(text, i, stop);
          if (!comment.closed) return comment;
          i = comment.end;
          continue;
        }
        calls.push(0);
      } else {
        calls.pop();
        if (!calls.length) return { end: i + 1, closed: true };
      }
    }
    i++;
  }
  return { end: stop, closed: false };
}

/** Decode SPL escapes once. Regex escapes not belonging to SPL survive verbatim. */
export function decodeQuoted(rawInner: string, quote: string): string {
  return rawInner.replace(/\\([\s\S])/g, (raw: string, next: string) => {
    if (next === quote || next === "\\") return next;
    if (next === "n") return "\n";
    if (next === "t") return "\t";
    if (next === "r") return "\r";
    return raw;
  });
}

type Kind = "space" | "comment" | "macro" | "single" | "double" | "escape" | "word" | "dashboard" | "symbol";
export interface SourceToken {
  start: number;
  end: number;
  kind: Kind;
  closed: boolean;
  /** Nesting just before this token, local to the current bracketed pipeline. */
  parens: number;
  brackets: number;
}

/** Whitespace and comments are tokens too. Slicing [start, end) recovers every original code unit. */
export function* sourceTokens(text: string, start = 0, stop = text.length): Generator<SourceToken> {
  const outer: number[] = [];
  let parens = 0;
  for (let i = start; i < stop;) {
    const ch = text[i]!;
    let kind: Kind = "symbol";
    let closed = true;
    let end = Math.min(stop, i + (text.codePointAt(i)! > 0xffff ? 2 : 1));
    if (ch === "`" || ch === "'" || ch === '"') {
      kind = ch === "`" ? (text.startsWith("```", i) ? "comment" : "macro") : (ch === "'" ? "single" : "double");
      ({ end, closed } = readDelimited(text, i, stop));
    } else if (ch === "\\") {
      kind = "escape";
      end = Math.min(end + (text.codePointAt(end)! > 0xffff ? 2 : 1), stop);
    } else if (/\s/.test(ch)) {
      kind = "space";
      while (end < stop && /\s/.test(text[end]!)) end++;
    } else if (/[A-Za-z0-9_]/.test(ch)) {
      kind = "word";
      while (end < stop && /[A-Za-z0-9_]/.test(text[end]!)) end++;
    } else if (ch === "$") {
      let j = end;
      while (j < stop && /[A-Za-z0-9_.:|-]/.test(text[j]!)) j++;
      if (j > end && j < stop && text[j] === "$") {
        kind = "dashboard";
        end = j + 1;
      }
    }
    yield { start: i, end, kind, closed, parens, brackets: outer.length };
    if (ch === "[") {
      outer.push(parens);
      parens = 0;
    } else if (ch === "]" && outer.length) {
      parens = outer.pop()!;
    } else if (ch === "(") parens++;
    else if (ch === ")" && parens) parens--;
    i = end;
  }
}

export interface ScannedSource {
  fence?: EditorFence;
  comments: Span[];
  unclosedComment?: number;
  mapPayloads: Span[];
  unclosedMap: boolean;
}

interface CommandCursor {
  head: boolean;
  map: "candidate" | "confirmed" | undefined;
  search: "none" | "name" | "equals";
  separator: boolean;
}

function newCommand(): CommandCursor {
  return { head: true, map: undefined, search: "none", separator: true };
}

/** A pipe or a map option is significant only in its own unquoted command frame. */
export function scanSource(text: string, editor = true): ScannedSource {
  const fence = editor ? editorFence(text) : undefined;
  const out: ScannedSource = { fence, comments: [], mapPayloads: [], unclosedMap: false };
  const stack: CommandCursor[] = [];
  let cmd = newCommand();
  const [from, stop] = fence?.body ?? [0, text.length];
  for (const t of sourceTokens(text, from, stop)) {
    const { start, end, kind } = t;
    if (kind === "space" || kind === "comment") {
      if (kind === "comment") {
        if (t.closed) out.comments.push([start, end]);
        else out.unclosedComment = start;
      }
      cmd.separator = true;
      continue;
    }
    const ch = text[start];
    if (ch === "[") {
      cmd.head = cmd.separator = false;
      cmd.search = "none";
      stack.push(cmd);
      cmd = newCommand();
    } else if (ch === "]" && stack.length) {
      cmd = stack.pop()!;
    } else if (ch === "|" && !t.parens) {
      cmd = newCommand();
    } else if (cmd.head) {
      cmd.head = cmd.separator = false;
      if (kind === "word" && text.slice(start, end).toLowerCase() === "map") cmd.map = "candidate";
    } else if (cmd.map && !t.parens) {
      if (cmd.map === "candidate") {
        // "map=..." and "map.field=..." start implicit search predicates, not map commands.
        if (!cmd.separator || /[.!=<>]/.test(ch!) || /^(?:IN|NOT|LIKE)$/i.test(text.slice(start, end))) {
          cmd.map = undefined;
          continue;
        }
        cmd.map = "confirmed";
      }
      if (cmd.search === "equals" && kind === "double") {
        if (!t.closed) out.unclosedMap = true;
        else if (end > start + 2) out.mapPayloads.push([start + 1, end - 1]);
      }
      if (cmd.search === "name" && ch === "=") cmd.search = "equals";
      else if (cmd.separator && kind === "word" && text.slice(start, end).toLowerCase() === "search") cmd.search = "name";
      else cmd.search = "none";
      cmd.separator = ch === ",";
    }
  }
  return out;
}

/** Keep CR, LF and the exact UTF-16 width (including both halves of astral characters). */
export function maskRanges(text: string, spans: readonly Span[]): string {
  if (!spans.length) return text;
  const pieces: string[] = [];
  let cursor = 0;
  for (const [start, end] of [...spans].sort((a, b) => a[0] - b[0])) {
    if (end <= cursor) continue;
    if (start > cursor) pieces.push(text.slice(cursor, start));
    pieces.push(text.slice(Math.max(cursor, start), end).replace(/[^\r\n]/g, " "));
    cursor = end;
  }
  return pieces.join("") + text.slice(cursor);
}

/** Build once per source used for many remappings; line and column are one-based. */
export function positionIndex(text: string): (offset: number) => Position {
  const starts = [0];
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  return (offset: number) => {
    offset = Math.max(0, Math.min(offset, text.length));
    let lo = 0, hi = starts.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (starts[mid]! <= offset) lo = mid;
      else hi = mid;
    }
    return { line: lo + 1, column: offset - starts[lo]! + 1, offset };
  };
}
