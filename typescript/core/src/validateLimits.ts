// Role: Turn the effective classic profile into scoped capacity facts, not syntax rejections.
import type { Command, Pipeline } from "./ast.js";
import { addWarning, type ValidationResult } from "./models/result.js";
import { DEFAULT_REGISTRY, type Registry } from "./registry.js";
import { profileLimits, resolveLimit, type ResolvedLimit } from "./analyzer/limitsSemantic.js";
import { limitEvidence } from "./diagnostics/limits.js";
import { posFromOffset } from "./preprocess.js";

const number = (n: number) => n.toLocaleString("en-US");

/** UTF-16 positions are independent of the instance's UTF-8 search-text budget. */
function utf8Length(text: string): number {
  let n = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

export function validateTextBudget(result: ValidationResult, configured: Readonly<Record<string, number>>): void {
  const source = "default.max_search_string_size";
  const limit = configured[source];
  if (!limit || limit < 0) return;
  const original = utf8Length(result.spl);
  const expanded = result.macroExpansion?.didExpand ? utf8Length(result.macroExpansion.expandedSpl) : original;
  const requested = Math.max(original, expanded);
  if (requested <= limit) return;
  addWarning(result, "LIMBYT",
    `Known SPL text is ${number(requested)} UTF-8 bytes, over [default] max_search_string_size (${number(limit)} bytes).`,
    posFromOffset(result.spl, 0), posFromOffset(result.spl, result.spl.length), undefined,
    { reasonId: "limit.search_bytes", params: { command: "search", limit, value: limit, unit: "bytes", source,
      requested, original, expanded, baseline: 0 } });
}

function message(name: string, cap: ResolvedLimit): string {
  const amount = number(cap.value);
  switch (cap.key) {
    case "subsearch":
      return cap.conflict !== undefined
        ? `Subsearch reference: ${amount} rows. Search Manual: 10,000; limits.conf spec: ${cap.conflict}. Confirm the instance setting.`
        : `Subsearch capacity: ${amount} rows (${cap.source}).`;
    case "join_subsearch":
      return `Join right side: ${amount} rows, limited by ${cap.source}. max controls matches per left row only.`;
    case "append":
    case "union":
      return `${name}${name === "union" ? " (non-streaming branch)" : ""} maxout: ${amount} rows (${cap.source === "command" ? "command default" : "explicit option"}).`;
    case "transaction":
      return `Transaction maxevents: ${amount}. In-flight limits [transactions]: ${number(cap.constraints!["transactions.maxopentxn"]!)} transactions, ${number(cap.constraints!["transactions.maxopenevents"]!)} events.`;
    case "sort":
      return `sort returns up to ${amount} rows by default. Use sort 0 to remove this row limit.`;
    case "mvexpand":
      return `mvexpand uses a ${amount} MB batch budget (${cap.source}); an oversized batch may be truncated.`;
    case "stats_memory":
      return `${name} memory estimate: ${amount} MB (${cap.source}). ${cap.consequence === "stopAdding" ? "Fields may stop being added." : "Aggregation may spill to disk."}`;
    default:
      return `${name}: ${amount} ${cap.unit} (${cap.source}).`;
  }
}

function report(
  cmd: Command,
  result: ValidationResult,
  cap?: ResolvedLimit,
  child?: { start: Command["start"]; end: Command["end"] },
) {
  if (!cap || (cap.key === "mvexpand" && cap.value === 0)) return;
  const command = cmd.name.toLowerCase();
  // Preserve the old appendcols subscription, without giving it the generic subsearch value.
  const code = !child && command === "appendcols" ? "LIMSUB" : "LIM" + cap.key.toUpperCase().slice(0, 3);
  const requested = cap.key === "makeresults" ? Number(cmd.options.count ?? 1) : undefined;
  if (requested !== undefined && !(requested > cap.value)) return;
  const span = child ?? cmd;
  const { key, value, source } = cap;
  const params = limitEvidence(command, cap, requested);
  addWarning(result, code, requested === undefined ? message(command, cap) :
    `makeresults count=${number(requested)} exceeds ${source} (${number(value)} rows); results may be limited.`,
    span.start, span.end, undefined, { reasonId: "limit." + key, params });
}

export function validateLimits(
  pipeline: Pipeline,
  result: ValidationResult,
  registry: Registry = DEFAULT_REGISTRY,
  effectiveLimits: Readonly<Record<string, number>> = {},
  depth = 0,
): void {
  const depthKey = "search.max_subsearch_depth";
  const baseline = profileLimits(registry.profile)[depthKey]!;
  const limit = effectiveLimits[depthKey] ?? baseline;
  for (const cmd of pipeline.commands) {
    report(cmd, result, resolveLimit(cmd, effectiveLimits, registry));
    for (const sub of cmd.subsearches ?? (cmd.subsearch ? [cmd.subsearch] : [])) {
      if (depth + 1 > limit && limit >= 0) {
        addWarning(result, "LIMDEP",
          `Subsearch nesting depth ${depth + 1} exceeds [search] max_subsearch_depth (${limit}).`,
          sub.start, sub.end, undefined,
          { reasonId: "limit.subsearch_depth", params: { requested: depth + 1, command: cmd.name, source: depthKey,
            value: limit, limit, unit: "levels", baseline } });
      }
      if (sub.role === "predicate" || sub.role === "scalar") {
        report(cmd, result, resolveLimit(cmd, effectiveLimits, registry, sub.role), sub);
      }
    }
  }
}
