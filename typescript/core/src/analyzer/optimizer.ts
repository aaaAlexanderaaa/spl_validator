// Role: Produce span-anchored optimization facts from the parsed pipeline, field transfer and active limits.
import type { Command, Pipeline } from "../ast.js";
import type { DiagnosticIdentity, DiagnosticParams } from "../models/result.js";
import type { Position } from "../tokens.js";
import { DEFAULT_REGISTRY, type Registry } from "../registry.js";
import { positionIndex } from "../fidelity.js";
import { advice } from "../diagnostics/advice.js";
import { limitCopy, limitEvidence } from "../diagnostics/limits.js";
import { defaultReason } from "../diagnostics/reasons.js";
import { fieldTransferFor } from "./fieldTransfer.js";
import type { FieldLineageGraph } from "./lineageTypes.js";
import { resolveLimit } from "./limitsSemantic.js";
import { canCountIndexed, independentFilter, leaves, unquote, wildcardTerms } from "./optimizerPredicates.js";

export type OptimizationCategory = "performance" | "efficiency" | "reliability";
export type OptimizationImpact = "high" | "medium" | "low";

export interface OptimizationAdvice extends DiagnosticIdentity {
  id: string;
  category: OptimizationCategory;
  impact: OptimizationImpact;
  titleZh: string;
  titleEn: string;
  problemZh: string;
  problemEn: string;
  suggestionZh: string;
  suggestionEn: string;
  stageIndex: number;
  start: Position;
  end: Position;
}

/** Keep the evidence in the same form as the limit reporter, including the actual winning setting. */
export function limitParams(cmd: Command, effective: Record<string, number> | undefined, registry: Registry) {
  const cap = resolveLimit(cmd, effective, registry);
  if (!cap) return;
  return limitEvidence(cmd.name.toLowerCase(), cap);
}

export function analyzeOptimizations(
  pipeline: Pipeline,
  workingSpl: string,
  effectiveLimits?: Record<string, number>,
  registry: Registry = DEFAULT_REGISTRY,
  lineage?: FieldLineageGraph,
): OptimizationAdvice[] {
  const output: OptimizationAdvice[] = [];
  const cmds = pipeline.commands;
  if (!cmds.length) return output;
  const names = cmds.map((c) => registry.canonicalCommandName(c.name));
  const transfer = fieldTransferFor(pipeline, workingSpl, { registry, lineage });
  let positions: ReturnType<typeof positionIndex> | undefined;
  const position = (offset: number) => (positions ??= positionIndex(workingSpl))(offset);

  function emit(
    id: string, stageIndex: number, category: OptimizationCategory, impact: OptimizationImpact,
    params: DiagnosticParams = {}, span: Pick<Command, "start" | "end"> = cmds[stageIndex]!,
    reasonId = defaultReason(id),
  ) {
    const copy = reasonId.startsWith("limit.") ? limitCopy : advice;
    const [titleZh, problemZh, suggestionZh] = copy(reasonId, params, true)!;
    const [titleEn, problemEn, suggestionEn] = copy(reasonId, params, false)!;
    output.push({
      id, reasonId, params, profile: registry.profile, category, impact, stageIndex,
      start: span.start, end: span.end, titleZh, problemZh, suggestionZh, titleEn, problemEn, suggestionEn,
    });
  }

  const first = cmds[0]!;
  if (names[0] === "search" && first.predicate) {
    let hasIndex = false, hasType = false, wildcard = false;
    for (const node of leaves(first.predicate)) {
      if (!["=", "==", "IN"].includes(node.operator ?? "")) continue;
      const name = node.field?.toLowerCase();
      if (name === "index") {
        hasIndex = true;
        if (unquote(node.value ?? "") === "*") wildcard = true;
      }
      if (name === "sourcetype") hasType = true;
    }
    if (!hasIndex && !first.subsearch) emit("OPT_MISSING_INDEX", 0, "performance", "high");
    if (wildcard) emit("OPT_WILDCARD_INDEX", 0, "performance", "high");
    if (hasIndex && !hasType) emit("OPT_MISSING_SOURCETYPE", 0, "efficiency", "medium");
    if (hasIndex && names[1] === "stats" && canCountIndexed(first, cmds[1]!)) {
      emit("OPT_TSTATS_OPPORTUNITY", 0, "performance", "medium", {}, { start: first.start, end: cmds[1]!.end });
    }
  }

  for (const [i, cmd] of cmds.entries()) {
    const name = names[i]!;
    const stage = transfer.stages[i]!;
    switch (name) {
      case "search":
        for (const term of wildcardTerms(cmd.predicate, workingSpl, position)) {
          emit("OPT_LEADING_WILDCARD", i, "performance", "high", { target: term.target }, term);
        }
        break;
      case "join": {
        const cap = limitParams(cmd, effectiveLimits, registry);
        emit("OPT_JOIN_ALTERNATIVE", i, "performance", "high", cap ?? { command: name },
          cmd, cap ? "limit.join_subsearch" : "join.cost");
        break;
      }
      case "append":
      case "appendcols": {
        const cap = limitParams(cmd, effectiveLimits, registry);
        if (cap && cmd.subsearch && (cap.limit ?? 0) > 0) emit("OPT_SUBSEARCH_TRUNCATION", i, "reliability", "medium", cap);
        break;
      }
      case "transaction": {
        const bounded = ["maxspan", "maxpause", "maxevents"].some((k) => k in cmd.options);
        emit("OPT_TRANSACTION_COST", i, "performance", bounded ? "medium" : "high", { command: name, bounded });
        break;
      }
      case "sort":
        if (String(cmd.options.limit ?? cmd.args[0]?.value ?? "") === "0") {
          emit("OPT_SORT_UNLIMITED", i, "efficiency", "medium", { command: name });
        }
        break;
      case "table":
      case "fields":
        if (!stage.projection?.exclude && stage.projection?.patterns.includes("*")) {
          emit("OPT_TABLE_WILDCARD", i, "efficiency", "medium", { command: name });
        }
        break;
      case "rex":
      case "spath":
      case "mvexpand": {
        const independent = independentFilter(transfer.stages, i);
        if (independent) {
          const id = name === "mvexpand" ? "OPT_EARLY_MVEXPAND" : name === "rex" ? "OPT_EARLY_REX" : "OPT_EARLY_SPATH";
          emit(id, i, "performance", name === "mvexpand" ? "high" : "medium", {
            command: name, fields: stage.writes.map((w) => w.field), filterStageIndex: independent.index,
            readVersions: independent.readValues.map((v) => v.valueId),
          }, cmd, name === "mvexpand" ? "mvexpand.early" : "extraction.early");
        }
        break;
      }
      case "eval": {
        if (names[i - 1] === "eval") break;
        let end = i;
        while (names[end + 1] === "eval") end++;
        if (end > i) emit("OPT_MERGE_EVAL_CHAIN", i, "efficiency", "low", { count: end - i + 1 },
          { start: cmd.start, end: cmds[end]!.end });
        break;
      }
    }
  }
  return output;
}
