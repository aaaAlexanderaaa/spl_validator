// Role: Locate macro calls and bind actual arguments using the same delimiters as the outer SPL scanner.
import type { MacroDefinition } from "../context.js";
import { editorFence, sourceTokens, type Span } from "../fidelity.js";

export interface ParsedMacroCall {
  name: string;
  args: string[];
  argSpans: Span[];
  raw: string;
  start: number;
  end: number;
}

export function parseMacroCallContent(inner: string, start: number, end: number, raw: string): ParsedMacroCall {
  const open = inner.indexOf("(");
  const close = inner.trimEnd().length - 1;
  const call: ParsedMacroCall = { name: inner.trim(), args: [], argSpans: [], raw, start, end };
  if (open < 0 || inner[close] !== ")") return call;
  call.name = inner.slice(0, open).trim();
  if (!inner.slice(open + 1, close).trim()) return call;

  let first = open + 1;
  let cursor = first;
  let decoded = "";
  function append(until: number): void {
    const value = inner.slice(first, until);
    const from = start + 1 + first + value.length - value.trimStart().length;
    call.args.push((decoded + inner.slice(cursor, until)).trim());
    call.argSpans.push([from, from + value.trim().length]);
    first = cursor = until + 1;
    decoded = "";
  }
  for (const t of sourceTokens(inner, first, close)) {
    if (t.kind === "escape" && inner[t.start + 1] === ",") {
      decoded += inner.slice(cursor, t.start) + ",";
      cursor = t.end;
    } else if (t.kind === "symbol" && inner[t.start] === "," && !t.parens && !t.brackets) {
      append(t.start);
    }
  }
  append(close);
  return call;
}

export function* iterMacroCalls(spl: string, editor = true): Generator<ParsedMacroCall> {
  if (!spl.includes("`")) return;
  const fence = editor ? editorFence(spl) : undefined;
  const [start, stop] = fence?.body ?? [0, spl.length];
  for (const t of sourceTokens(spl, start, stop)) {
    if (t.kind !== "macro" || !t.closed) continue;
    const raw = spl.slice(t.start, t.end);
    const inner = raw.slice(1, -1);
    if (inner.trim()) yield parseMacroCallContent(inner, t.start, t.end, raw);
  }
}

export function scanTopLevelMacroCalls(spl: string): ParsedMacroCall[] {
  return [...iterMacroCalls(spl)];
}

export interface BoundArgument {
  value: string;
  span: Span;
}

/** Only a leading identifier followed by a single '=' is a name. Inner comparisons remain intact. */
export function bindMacroArgs(def: MacroDefinition, call: ParsedMacroCall): Map<string, BoundArgument> | null {
  const formals = new Set(def.args);
  if (formals.size !== def.args.length || formals.has("") || def.args.length !== call.args.length) return null;
  const bound = new Map<string, BoundArgument>();
  let positional = 0;
  let sawNamed = false;
  for (const [index, arg] of call.args.entries()) {
    const named = /^([A-Za-z_]\w*)\s*=(?!=)\s*/.exec(arg);
    if (named) sawNamed = true;
    else if (sawNamed) return null;
    const key = named?.[1] ?? def.args[positional++]!;
    const offset = named?.[0].length ?? 0;
    const value = arg.slice(offset);
    if (!value || !formals.has(key) || bound.has(key)) return null;
    const [start, end] = call.argSpans[index]!;
    bound.set(key, { value, span: [start + offset, end] });
  }
  return bound;
}
