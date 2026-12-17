// Role: Expand bound SPL macros offline, tracking half-open source spans, partial results and independent limits.
import { macroLookupKey, type MacroDefinition, type ProjectContext } from "../context.js";
import { positionIndex } from "../fidelity.js";
import { OFFICIAL_LIMITS } from "../analyzer/limitsSemantic.js";
import { Severity, type ValidationIssue, type DiagnosticParams } from "../models/result.js";
import { bindMacroArgs, iterMacroCalls, type BoundArgument, type ParsedMacroCall } from "./scanner.js";
import { checkValidation } from "./validation.js";
import type { SourceSpanMapping } from "./mapping.js";

export type { SourceSpanMapping } from "./mapping.js";
export { remapExpandedOffset, remapIssueToOriginal } from "./mapping.js";

export interface MacroExpansionRecord {
  id: string;
  macroName: string;
  arity: number;
  rawCall: string;
  args: string[];
  definition: string | null;
  expandedText: string;
  depth: number;
  origStart: number;
  origEnd: number;
  expandedStart: number;
  expandedEnd: number;
  parentId: string | null;
  status: "expanded" | "undefined" | "arity_mismatch" | "cycle" | "iseval" |
    "depth_limit" | "budget" | "validation_failed" | "binding_error";
  validation?: "passed" | "failed" | "partial";
  source?: string;
}

export interface MacroExpansionOptions {
  /** Additional local analysis budget. Reaching it reports partial analysis, not invalid SPL. */
  maxDepth?: number;
  /** Splunk [search] max_macro_depth, independent of local resource budgets. */
  instanceMaxDepth?: number;
  strictMacros?: boolean;
}

export interface MacroExpansionResult {
  originalSpl: string;
  expandedSpl: string;
  didExpand: boolean;
  spanMap: SourceSpanMapping[];
  expansions: MacroExpansionRecord[];
  unexpandedMacros: string[];
  diagnostics: ValidationIssue[];
  partial?: boolean;
}

function catalog(defs?: Record<string, MacroDefinition>): Map<string, Map<number, MacroDefinition>> {
  const index = new Map<string, Map<number, MacroDefinition>>();
  for (const [key, def] of Object.entries(defs ?? {})) {
    const arity = /\((\d+)\)$/.exec(key);
    const name = macroLookupKey(def.name || key.replace(/\(\d+\)$/, ""), 0);
    const group = index.get(name) ?? new Map<number, MacroDefinition>();
    group.set(arity ? Number(arity[1]) : def.args.length, def);
    index.set(name, group);
  }
  return index;
}

interface ArgumentSlice {
  name: string;
  from: number;
  to: number;
  exactStart?: number;
}

interface Segment {
  text: string;
  args: ArgumentSlice[];
}

/** Single substitution pass: values that contain another $name$ are never treated as templates. */
function substitute(
  definition: string, bindings: ReadonlyMap<string, BoundArgument>, sourceDelta: number | undefined, remaining: number,
): Segment | undefined {
  if (definition.length > remaining) return undefined;
  if (!bindings.size) return { text: definition, args: [] };
  let text = "";
  let cursor = 0;
  const args: ArgumentSlice[] = [];
  for (const token of definition.matchAll(/\$([^$\s]+)\$/g)) {
    const name = token[1]!;
    const binding = bindings.get(name);
    if (!binding) continue;
    const [start, end] = binding.span;
    text += definition.slice(cursor, token.index);
    const from = text.length;
    if (from + binding.value.length > remaining) return undefined;
    text += binding.value;
    args.push({
      name, from, to: text.length,
      ...(sourceDelta !== undefined && end - start === binding.value.length ? { exactStart: sourceDelta + start } : {}),
    });
    cursor = token.index! + token[0].length;
  }
  if (text.length + definition.length - cursor > remaining) return undefined;
  return { text: text + definition.slice(cursor), args };
}

function nonnegative(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

export function expandMacros(spl: string, context?: ProjectContext, options?: MacroExpansionOptions): MacroExpansionResult {
  const defs = catalog(context?.macros);
  const instanceDepth = nonnegative(
    options?.instanceMaxDepth ?? context?.effectiveLimits?.["search.max_macro_depth"],
    OFFICIAL_LIMITS["search.max_macro_depth"] ?? 100,
  );
  // Bounded local work even when a caller supplies a very large instance setting or a branching graph.
  const depthBudget = Math.min(512, nonnegative(options?.maxDepth, 512));
  const unitBudget = 2_000_000;
  let remaining = unitBudget;
  const maxRecords = 10_000;
  const spanMap: SourceSpanMapping[] = [];
  const expansions: MacroExpansionRecord[] = [];
  const diagnostics: ValidationIssue[] = [];
  const reported: MacroExpansionRecord[] = [];
  const unexpanded = new Set<string>();
  const position = positionIndex(spl);
  const active = new Set<string>();
  let partial = false;
  let didExpand = false;
  let exhausted = false;

  function report(
    record: MacroExpansionRecord, code: string, reasonId: string, severity: Severity,
    message: string, suggestion: string, params?: DiagnosticParams,
  ) {
    reported.push(record);
    diagnostics.push({
      code, reasonId, params: { target: record.macroName, ...params }, severity, message, suggestion,
      start: position(record.origStart), end: position(record.origEnd),
    });
  }

  function resolve(
    record: MacroExpansionRecord, call: ParsedMacroCall, sourceDelta: number | undefined,
  ): Segment | undefined {
    const { macroName: name, depth, arity } = record;
    const group = defs.get(macroLookupKey(name, 0));
    const def = group?.get(arity);
    if (expansions.length > maxRecords) {
      exhausted = true;
      record.status = "budget";
      report(record, "MAC008", "macro.budget", Severity.WARNING,
        "Local macro expansion record budget reached; analysis is partial.",
        "Review the remaining calls separately.", { value: maxRecords, unit: "calls" });
      return;
    }
    if (!def) {
      if (group) {
        record.status = "arity_mismatch";
        const expected = [...group.keys()].sort((a, b) => a - b);
        report(record, "MAC002", "macro.arity", Severity.ERROR,
          `Macro '${name}' called with ${arity} argument(s), expected ${expected.join(" or ")}`,
          "Use a declared macro arity.", { count: arity, expected });
      } else if (defs.size || options?.strictMacros) {
        report(record, "MAC001", "macro.undefined", options?.strictMacros ? Severity.ERROR : Severity.WARNING,
          `Undefined macro '${name}' (not found in supplied macros.conf)`, "Supply its definition in macros.conf.");
      }
      return;
    }
    record.definition = def.definition;
    if (def.source) record.source = def.source;
    if (sourceDelta === undefined && active.has(macroLookupKey(name, arity))) {
      record.status = "cycle";
      report(record, "MAC003", "macro.cycle", Severity.ERROR, `Recursive macro expansion cycle detected for '${name}'`,
        "Break the recursive macro reference in macros.conf.");
      return;
    }
    if (depth >= instanceDepth) {
      record.status = "depth_limit";
      report(record, "MAC007", "macro.instanceDepth", Severity.ERROR,
        `Macro '${name}' exceeds [search] max_macro_depth=${instanceDepth}`,
        "Reduce nested macro references or check the active instance limit.",
        { key: "search.max_macro_depth", value: instanceDepth });
      return;
    }
    if (depth >= depthBudget) {
      record.status = "budget";
      report(record, "MAC008", "macro.budget", Severity.WARNING,
        `Local macro depth budget (${depthBudget}) reached at '${name}'; analysis is partial.`,
        "Increase the local analysis budget to inspect this branch.", { value: depthBudget, unit: "depth" });
      return;
    }
    const bound = bindMacroArgs(def, call);
    if (!bound) {
      record.status = "binding_error";
      report(record, "MAC002", "macro.binding", Severity.ERROR,
        `Cannot bind arguments for '${name}': missing, duplicate or conflicting parameter`,
        "Check the formal parameter list and use each name once.");
      return;
    }
    if (def.iseval) {
      record.status = "iseval";
      report(record, "MAC004", "macro.iseval", Severity.WARNING,
        `Eval-based macro '${name}' cannot be evaluated offline; analysis is partial.`,
        "Review the runtime definition separately.");
      return;
    }
    if (def.validation) {
      const check = checkValidation(def.validation, bound);
      record.validation = check.status;
      if (check.status === "failed") {
        record.status = "validation_failed";
        const detail = check.message || def.errormsg;
        report(record, "MAC005", "macro.validationFailed", Severity.ERROR,
          detail || `Macro '${name}' failed its validation expression`,
          "Check the macro arguments and validation expression.", { validationMessage: detail });
        return;
      }
      if (check.status === "partial") {
        partial = true;
        report(record, "MAC006", "macro.validationPartial", Severity.WARNING,
          `Macro '${name}' validation is not statically decidable; analysis is partial.`,
          "Review the validation expression and runtime values.");
      }
    }
    const segment = substitute(def.definition, bound, sourceDelta, remaining);
    if (!segment) {
      exhausted = true;
      record.status = "budget";
      report(record, "MAC008", "macro.budget", Severity.WARNING,
        "Local macro expansion size budget reached; analysis is partial.",
        "Review the remaining calls separately.", { value: unitBudget, unit: "UTF-16" });
      return;
    }
    remaining -= segment.text.length;
    record.status = "expanded";
    didExpand = true;
    return segment;
  }

  function expand(segment: Segment, parent: MacroExpansionRecord | null, base: number): string {
    const { text, args } = segment;
    let out = "";
    let cursor = 0;
    let argIndex = 0;

    // Split literal text at actual-argument boundaries; only direct text is editable.
    function literal(until: number): void {
      while (cursor < until) {
        while (args[argIndex] && args[argIndex]!.to <= cursor) argIndex++;
        const arg = args[argIndex];
        const inside = arg && cursor >= arg.from;
        const end = arg ? Math.min(until, inside ? arg.to : arg.from) : until;
        const start = base + out.length;
        const argument = inside && arg.exactStart !== undefined
          ? { name: arg.name, start: arg.exactStart + cursor - arg.from, end: arg.exactStart + end - arg.from }
          : undefined;
        spanMap.push({
          expandedStart: start, expandedEnd: start + end - cursor,
          origStart: parent ? parent.origStart : cursor, origEnd: parent ? parent.origEnd : end,
          origin: parent ? (inside ? "argument" : "definition") : "direct",
          ...(parent ? { macroId: parent.id } : {}), ...(argument ? { argument } : {}),
        });
        out += text.slice(cursor, end);
        cursor = end;
      }
    }

    for (const call of iterMacroCalls(text, !parent)) {
      if (exhausted) break;
      literal(call.start);
      const start = base + out.length;
      const record: MacroExpansionRecord = {
        id: `mac_${expansions.length + 1}`, macroName: call.name, arity: call.args.length,
        rawCall: call.raw, args: call.args, definition: null, expandedText: call.raw,
        depth: parent ? parent.depth + 1 : 0, parentId: parent?.id ?? null,
        origStart: parent ? parent.origStart : call.start, origEnd: parent ? parent.origEnd : call.end,
        expandedStart: start, expandedEnd: start + call.raw.length, status: "undefined",
      };
      expansions.push(record);
      // A nested call written inside a literal argument is finite syntax, not a back-edge
      // in the definition graph. Retain that distinction through identity-like expansions.
      while (args[argIndex] && args[argIndex]!.to <= call.start) argIndex++;
      const arg = args[argIndex];
      const sourceDelta = !parent ? 0 :
        (arg?.exactStart !== undefined && arg.from <= call.start && arg.to >= call.end
          ? arg.exactStart - arg.from : undefined);
      const child = resolve(record, call, sourceDelta);
      if (child) {
        const key = macroLookupKey(call.name, record.arity);
        const ancestor = active.has(key);
        active.add(key);
        record.expandedText = expand(child, record, start);
        record.expandedEnd = start + record.expandedText.length;
        if (!ancestor) active.delete(key);
      } else {
        partial = true;
        unexpanded.add(call.name);
        spanMap.push({
          expandedStart: start, expandedEnd: record.expandedEnd,
          origStart: record.origStart, origEnd: record.origEnd, macroId: record.id,
          origin: parent ? "unresolved" : "direct",
        });
      }
      out += record.expandedText;
      cursor = call.end;
    }
    literal(text.length);
    return out;
  }

  const expandedSpl = expand({ text: spl, args: [] }, null, 0);
  // Each record's half-open extent settles only after its nested expansion returns.
  if (diagnostics.length) {
    const expandedAt = positionIndex(expandedSpl);
    diagnostics.forEach((issue, index) => {
      const record = reported[index]!;
      issue.expandedStart = expandedAt(record.expandedStart);
      issue.expandedEnd = expandedAt(record.expandedEnd);
    });
  }
  return {
    originalSpl: spl, expandedSpl, didExpand, spanMap, expansions, diagnostics, partial,
    unexpandedMacros: [...unexpanded].sort(),
  };
}
