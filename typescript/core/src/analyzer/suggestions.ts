// Role: Project shared performance facts and remaining style rules onto the legacy BEST warning channel.
import type { Pipeline } from "../ast.js";
import { DEFAULT_REGISTRY, type Registry } from "../registry.js";
import { addWarning, type ValidationResult, type DiagnosticParams } from "../models/result.js";
import { advice } from "../diagnostics/advice.js";
import { limitCopy } from "../diagnostics/limits.js";
import type { FieldLineageGraph } from "./lineageTypes.js";
import { orderedDedup } from "./optimizerPredicates.js";
import { analyzeOptimizations, limitParams, type OptimizationAdvice } from "./optimizer.js";

function legacyCode(opt: OptimizationAdvice): string | undefined {
  switch (opt.id) {
    case "OPT_TRANSACTION_COST": return opt.params?.bounded ? undefined : "BEST003";
    case "OPT_SORT_UNLIMITED": return "BEST006";
    case "OPT_TABLE_WILDCARD": return opt.params?.command === "table" ? "BEST007" : undefined;
    case "OPT_MERGE_EVAL_CHAIN": return "BEST008";
    case "OPT_EARLY_REX": case "OPT_EARLY_SPATH": return "BEST009";
    case "OPT_JOIN_ALTERNATIVE": return "BEST010";
    case "OPT_LEADING_WILDCARD": return opt.params?.target?.endsWith("*") ? "BEST016" : undefined;
    default: return;
  }
}

export function checkSuggestions(
  pipeline: Pipeline, result: ValidationResult, spl = "", registry: Registry = DEFAULT_REGISTRY,
  lineage?: FieldLineageGraph, optimizations?: OptimizationAdvice[],
): void {
  const opts = optimizations ?? analyzeOptimizations(pipeline, spl, result.effectiveLimits, registry, lineage);
  const names = pipeline.commands.map((c) => registry.canonicalCommandName(c.name));
  const statsCount = names.filter((name) => name === "stats").length;

  for (const opt of opts) {
    const code = legacyCode(opt);
    if (!code || !opt.reasonId) continue;
    addWarning(result, code, opt.problemEn, opt.start, opt.end, opt.suggestionEn,
      { reasonId: opt.reasonId, params: opt.params, stageIndex: opt.stageIndex });
  }

  for (const [i, cmd] of pipeline.commands.entries()) {
    const command = names[i]!;
    const warn = (code: string, reasonId: string, params: DiagnosticParams = { command }) => {
      const copy = reasonId.startsWith("limit.") ? limitCopy : advice;
      const [, problem, suggestion] = copy(reasonId, params, false)!;
      addWarning(result, code, problem, cmd.start, cmd.end, suggestion, { reasonId, params, stageIndex: i });
    };
    if (command === "dedup" && i && names[i - 1] !== "sort" &&
        !orderedDedup(cmd, lineage?.stages[i]?.sortKeyIn)) {
      warn("BEST001", "dedup.order");
    }
    if (command === "join" && !("type" in cmd.options)) {
      warn("BEST002", "join.inner", { command, explicit: false });
    }
    if (command === "stats" && statsCount > 1 && i === names.length - 1) {
      warn("BEST004", "stats.multiple", { command, count: statsCount });
    }
    if (command === "sort") {
      const cap = limitParams(cmd, result.effectiveLimits, registry);
      if (!cap) continue;
      if (names[i + 1] === "head") warn("BEST005", "sort.beforeHead");
      else warn("BEST006", "limit.sort", cap);
    }
    if (command === "mvexpand") {
      const cap = limitParams(cmd, result.effectiveLimits, registry);
      warn("BEST013", "limit.mvexpand", cap ?? { command });
    }
    if (command === "spath") warn("BEST014", "spath.cost");
  }
}
