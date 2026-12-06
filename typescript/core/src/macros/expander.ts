// Role: Expand nested and parameterized Splunk backtick macros with cycle detection and exact source-span remapping.
import type { MacroDefinition, ProjectContext } from "../context.js";
import { macroLookupKey } from "../context.js";
import { posFromOffset } from "../preprocess.js";
import type { Position } from "../tokens.js";
import { Severity } from "../models/result.js";
import type { ValidationIssue } from "../models/result.js";
import { scanTopLevelMacroCalls } from "./scanner.js";

export interface SourceSpanMapping {
  expandedStart: number;
  expandedEnd: number;
  origStart: number;
  origEnd: number;
  macroId?: string;
}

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
  status: "expanded" | "undefined" | "arity_mismatch" | "cycle" | "iseval";
  source?: string;
}

export interface MacroExpansionOptions {
  maxDepth?: number;
  /** Emit MAC001 as error instead of warning when a macro is missing from supplied ProjectContext.macros. */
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
}

function substituteMacroArgs(def: MacroDefinition, args: string[]): string {
  let out = def.definition;
  for (let idx = 0; idx < def.args.length; idx++) {
    const param = def.args[idx]!;
    const value = args[idx] ?? "";
    const pattern = new RegExp(`\\$${escapeRegExp(param)}\\$`, "g");
    out = out.replace(pattern, () => value);
  }
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function lookupMacro(
  macros: Record<string, MacroDefinition>,
  name: string,
  arity: number,
): { def?: MacroDefinition; availableArities: number[] } {
  const exactKey = macroLookupKey(name, arity);
  if (macros[exactKey]) {
    return { def: macros[exactKey], availableArities: [arity] };
  }
  const lowerBase = name.trim().toLowerCase();
  const arities: number[] = [];
  for (const [k, v] of Object.entries(macros)) {
    const vBase = (v.name || k.replace(/\(\d+\)$/, "")).trim().toLowerCase();
    if (vBase === lowerBase) {
      const m = /\((\d+)\)$/.exec(k);
      const a = m ? parseInt(m[1]!, 10) : v.args.length;
      if (a === arity) return { def: v, availableArities: [a] };
      arities.push(a);
    }
  }
  return { availableArities: arities.sort((a, b) => a - b) };
}

export function expandMacros(
  spl: string,
  context?: ProjectContext,
  options?: MacroExpansionOptions,
): MacroExpansionResult {
  const macros = context?.macros;
  const maxDepth = options?.maxDepth ?? 16;
  const strictMacros = options?.strictMacros ?? false;
  const hasMacroCatalog = macros !== undefined && Object.keys(macros).length > 0;

  const spanMap: SourceSpanMapping[] = [];
  const expansions: MacroExpansionRecord[] = [];
  const diagnostics: ValidationIssue[] = [];
  const unexpandedSet = new Set<string>();
  let nextId = 1;
  let didExpand = false;

  const expandSegment = (
    text: string,
    origStart: number,
    origEnd: number,
    depth: number,
    stack: Set<string>,
    parentId: string | null,
    outStartOffset: number,
  ): string => {
    const calls = scanTopLevelMacroCalls(text);
    if (!calls.length) {
      if (text.length > 0) {
        spanMap.push({
          expandedStart: outStartOffset,
          expandedEnd: outStartOffset + text.length,
          origStart,
          origEnd,
          ...(parentId ? { macroId: parentId } : {}),
        });
      }
      return text;
    }

    let out = "";
    let cursor = 0;

    for (const call of calls) {
      if (call.start > cursor) {
        const lit = text.slice(cursor, call.start);
        const litOrigStart = depth === 0 ? call.start - lit.length : origStart;
        const litOrigEnd = depth === 0 ? call.start : origEnd;
        spanMap.push({
          expandedStart: outStartOffset + out.length,
          expandedEnd: outStartOffset + out.length + lit.length,
          origStart: litOrigStart,
          origEnd: litOrigEnd,
          ...(parentId ? { macroId: parentId } : {}),
        });
        out += lit;
      }

      const callOrigStart = depth === 0 ? call.start : origStart;
      const callOrigEnd = depth === 0 ? call.end : origEnd;
      const callPosStart = posFromOffset(spl, callOrigStart);
      const callPosEnd = posFromOffset(spl, Math.max(callOrigStart, callOrigEnd - 1));
      const key = macroLookupKey(call.name, call.args.length);
      const id = `mac_${nextId++}`;

      if (!hasMacroCatalog) {
        unexpandedSet.add(call.name);
        const expStart = outStartOffset + out.length;
        spanMap.push({
          expandedStart: expStart,
          expandedEnd: expStart + call.raw.length,
          origStart: callOrigStart,
          origEnd: callOrigEnd,
          macroId: id,
        });
        expansions.push({
          id,
          macroName: call.name,
          arity: call.args.length,
          rawCall: call.raw,
          args: call.args,
          definition: null,
          expandedText: call.raw,
          depth,
          origStart: callOrigStart,
          origEnd: callOrigEnd,
          expandedStart: expStart,
          expandedEnd: expStart + call.raw.length,
          parentId,
          status: "undefined",
        });
        out += call.raw;
        cursor = call.end;
        continue;
      }

      const { def, availableArities } = lookupMacro(macros!, call.name, call.args.length);

      if (!def) {
        unexpandedSet.add(call.name);
        const isArityMismatch = availableArities.length > 0;
        const status = isArityMismatch ? "arity_mismatch" : "undefined";
        const code = isArityMismatch ? "MAC002" : "MAC001";
        const message = isArityMismatch
          ? `Macro '${call.name}' called with ${call.args.length} argument(s), expected ${availableArities.join(" or ")}`
          : `Undefined macro '${call.name}' (not found in supplied macros.conf)`;
        diagnostics.push({
          code,
          severity: isArityMismatch || strictMacros ? Severity.ERROR : Severity.WARNING,
          message,
          start: callPosStart,
          end: callPosEnd,
          suggestion: isArityMismatch
            ? `Pass ${availableArities[0]} argument(s) to \`${call.name}(...)\` or define [${call.name}(${call.args.length})] in macros.conf.`
            : `Define [${key}] in macros.conf or supply the file via --macros.`,
        });
        const expStart = outStartOffset + out.length;
        spanMap.push({
          expandedStart: expStart,
          expandedEnd: expStart + call.raw.length,
          origStart: callOrigStart,
          origEnd: callOrigEnd,
          macroId: id,
        });
        expansions.push({
          id,
          macroName: call.name,
          arity: call.args.length,
          rawCall: call.raw,
          args: call.args,
          definition: null,
          expandedText: call.raw,
          depth,
          origStart: callOrigStart,
          origEnd: callOrigEnd,
          expandedStart: expStart,
          expandedEnd: expStart + call.raw.length,
          parentId,
          status,
        });
        out += call.raw;
        cursor = call.end;
        continue;
      }

      if (stack.has(key) || depth >= maxDepth) {
        const cycleMsg = stack.has(key)
          ? `Recursive macro expansion cycle detected for '${call.name}'`
          : `Macro expansion exceeded maximum nesting depth (${maxDepth}) at '${call.name}'`;
        diagnostics.push({
          code: "MAC003",
          severity: Severity.ERROR,
          message: cycleMsg,
          start: callPosStart,
          end: callPosEnd,
          suggestion: "Break the recursive macro reference in macros.conf.",
        });
        const expStart = outStartOffset + out.length;
        spanMap.push({
          expandedStart: expStart,
          expandedEnd: expStart + call.raw.length,
          origStart: callOrigStart,
          origEnd: callOrigEnd,
          macroId: id,
        });
        expansions.push({
          id,
          macroName: call.name,
          arity: call.args.length,
          rawCall: call.raw,
          args: call.args,
          definition: def.definition,
          expandedText: call.raw,
          depth,
          origStart: callOrigStart,
          origEnd: callOrigEnd,
          expandedStart: expStart,
          expandedEnd: expStart + call.raw.length,
          parentId,
          status: "cycle",
          ...(def.source ? { source: def.source } : {}),
        });
        out += call.raw;
        cursor = call.end;
        continue;
      }

      if (def.iseval) {
        diagnostics.push({
          code: "MAC004",
          severity: Severity.WARNING,
          message: `Eval-based macro '${call.name}' (iseval=true) cannot be statically evaluated offline; keeping call site intact`,
          start: callPosStart,
          end: callPosEnd,
          suggestion: "Static analysis skips runtime eval-macro expansion.",
        });
        const expStart = outStartOffset + out.length;
        spanMap.push({
          expandedStart: expStart,
          expandedEnd: expStart + call.raw.length,
          origStart: callOrigStart,
          origEnd: callOrigEnd,
          macroId: id,
        });
        expansions.push({
          id,
          macroName: call.name,
          arity: call.args.length,
          rawCall: call.raw,
          args: call.args,
          definition: def.definition,
          expandedText: call.raw,
          depth,
          origStart: callOrigStart,
          origEnd: callOrigEnd,
          expandedStart: expStart,
          expandedEnd: expStart + call.raw.length,
          parentId,
          status: "iseval",
          ...(def.source ? { source: def.source } : {}),
        });
        out += call.raw;
        cursor = call.end;
        continue;
      }

      didExpand = true;
      const substituted = substituteMacroArgs(def, call.args);
      const expStart = outStartOffset + out.length;
      const nextStack = new Set(stack);
      nextStack.add(key);

      // Reserve record slot before nested children so expansion order is parent-first
      const record: MacroExpansionRecord = {
        id,
        macroName: call.name,
        arity: call.args.length,
        rawCall: call.raw,
        args: call.args,
        definition: def.definition,
        expandedText: "",
        depth,
        origStart: callOrigStart,
        origEnd: callOrigEnd,
        expandedStart: expStart,
        expandedEnd: expStart,
        parentId,
        status: "expanded",
        ...(def.source ? { source: def.source } : {}),
      };
      expansions.push(record);

      const expandedChild = expandSegment(
        substituted,
        callOrigStart,
        callOrigEnd,
        depth + 1,
        nextStack,
        id,
        expStart,
      );
      record.expandedText = expandedChild;
      record.expandedEnd = expStart + expandedChild.length;

      out += expandedChild;
      cursor = call.end;
    }

    if (cursor < text.length) {
      const tail = text.slice(cursor);
      const tailOrigStart = depth === 0 ? cursor : origStart;
      const tailOrigEnd = depth === 0 ? text.length : origEnd;
      spanMap.push({
        expandedStart: outStartOffset + out.length,
        expandedEnd: outStartOffset + out.length + tail.length,
        origStart: tailOrigStart,
        origEnd: tailOrigEnd,
        ...(parentId ? { macroId: parentId } : {}),
      });
      out += tail;
    }

    return out;
  };

  const expandedSpl = expandSegment(spl, 0, spl.length, 0, new Set(), null, 0);

  return {
    originalSpl: spl,
    expandedSpl,
    didExpand,
    spanMap,
    expansions,
    unexpandedMacros: [...unexpandedSet].sort(),
    diagnostics,
  };
}

/**
 * Remap an offset inside expandedSpl back to the exact Position in originalSpl.
 */
export function remapExpandedOffset(
  spanMap: readonly SourceSpanMapping[],
  originalSpl: string,
  expandedOffset: number,
  isEnd = false,
): Position {
  if (!spanMap.length) return posFromOffset(originalSpl, expandedOffset);

  for (const seg of spanMap) {
    if (expandedOffset >= seg.expandedStart && expandedOffset <= seg.expandedEnd) {
      const expLen = seg.expandedEnd - seg.expandedStart;
      const origLen = seg.origEnd - seg.origStart;
      if (!seg.macroId && expLen === origLen) {
        const delta = expandedOffset - seg.expandedStart;
        return posFromOffset(originalSpl, seg.origStart + delta);
      }
      return posFromOffset(originalSpl, isEnd ? Math.max(seg.origStart, seg.origEnd - 1) : seg.origStart);
    }
  }
  const last = spanMap[spanMap.length - 1]!;
  return posFromOffset(originalSpl, Math.min(originalSpl.length, last.origEnd));
}

export function remapIssueToOriginal(
  issue: ValidationIssue,
  expansion: MacroExpansionResult,
): ValidationIssue {
  if (!expansion.didExpand) return issue;
  return {
    ...issue,
    start: remapExpandedOffset(expansion.spanMap, expansion.originalSpl, issue.start.offset, false),
    end: remapExpandedOffset(expansion.spanMap, expansion.originalSpl, issue.end.offset, true),
  };
}
