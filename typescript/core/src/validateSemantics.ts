// Role: Emit command-local semantic facts using parsed clauses, input versions and effective ordering.
import type { Command, Expression, Pipeline } from "./ast.js";
import { addWarning, type DiagnosticParams, type ValidationResult } from "./models/result.js";
import { DEFAULT_REGISTRY, type Registry } from "./registry.js";
import { fieldTransferFor } from "./analyzer/fieldTransfer.js";
import { boolOpt, stringArgs } from "./analyzer/lineageExtractors.js";
import type { FieldLineageGraph } from "./analyzer/lineageTypes.js";
import { advice } from "./diagnostics/advice.js";
import { orderedDedup } from "./analyzer/optimizerPredicates.js";
import { resolveLimit } from "./analyzer/limitsSemantic.js";
import { limitCopy, limitEvidence } from "./diagnostics/limits.js";

function* wildcardLists(cmd: Command): Generator<Expression> {
  const stack: Expression[] = [];
  for (const { value } of cmd.args) {
    if (value && typeof value === "object" && "kind" in value) stack.push(value as Expression);
  }
  while (stack.length) {
    const node = stack.pop()!;
    if (node.kind === "FunctionCall") {
      if (node.name.toLowerCase() === "in" && node.args.slice(1).some((arg) =>
        arg.kind === "Literal" && arg.type === "string" && String(arg.value).includes("*"))) yield node;
      for (const arg of node.args) stack.push(arg);
    } else if (node.kind === "BinaryOp") stack.push(node.right, node.left);
    else if (node.kind === "UnaryOp") stack.push(node.operand);
  }
}

export function validateSemantics(
  pipeline: Pipeline, result: ValidationResult, registry: Registry = DEFAULT_REGISTRY, lineage?: FieldLineageGraph,
): void {
  const transfer = fieldTransferFor(pipeline, result._lexSpl ?? result.spl, { registry, lineage });
  for (const stage of transfer.stages) {
    const { command: cmd, canonical: command, index: stageIndex } = stage;
    const def = registry.getCommand(cmd.name);
    if (!def) continue;
    const semanticCode = `SEM-${command.slice(0, 3).toUpperCase()}`;
    function warn(reasonId: string, extra: DiagnosticParams = {}, code = semanticCode, span: Pick<Command, "start" | "end"> = cmd) {
      const params = { command, ...extra };
      const [, problem, suggestion] = advice(reasonId, params, false)!;
      addWarning(result, code, problem, span.start, span.end, suggestion, { reasonId, params, stageIndex });
    }

    if (command === "where") {
      for (const node of wildcardLists(cmd)) warn("where.literalWildcard", {}, "SEM-IN", node);
    }
    if (command === "mvexpand" || command === "makemv") {
      const field = stringArgs(cmd)[0];
      if (field && ["_raw", "_time", "_indextime"].includes(field)) warn("mv.internalField", { field });
    }
    if (command === "streamstats" && cmd.options.time_window !== undefined && stage.sortKeyIn && stage.sortKeyIn !== "_time") {
      warn("streamstats.timeOrder", { field: stage.sortKeyIn }, "SEM-ORD");
    }
    switch (def.semantic_key) {
      case "by_clause_excludes":
      case "stats_by": {
        const fields = cmd.clauses.BY?.fields;
        if (!fields?.length) break;
        const enrich = command === "eventstats" || command === "streamstats";
        warn(enrich ? "group.enrich" : "group.excludes", { fields }, "SEM-BY");
        break;
      }
      case "join_excludes":
      case "join":
        if (String(cmd.options.type ?? "inner").toLowerCase() === "inner") {
          warn("join.inner", { explicit: "type" in cmd.options });
        }
        break;
      case "keeps_first":
      case "dedup":
        warn(orderedDedup(cmd, stage.sortKeyIn) ? "dedup.remove" : "dedup.order");
        break;
      case "lookup_input_required": warn("lookup.match"); break;
      case "transaction":
      case "transaction_orphans":
        if (!boolOpt(cmd.options.keeporphans)) warn("transaction.orphans");
        break;
      case "map_expensive": warn("map.cost"); break;
      case "top_rare_excludes": case "top": case "rare": warn("rank.missing"); break;
      case "filters_events": case "where": case "regex_filters": case "regex":
        warn("events.filter");
        break;
      default:
        if (!def.filters_events) break;
        if (command === "head" || command === "tail") {
          const cap = resolveLimit(cmd, result.effectiveLimits, registry);
          if (cap) {
            const reasonId = "limit." + cap.key;
            const params = limitEvidence(cmd.name.toLowerCase(), cap);
            const [, problem, suggestion] = limitCopy(reasonId, params, false);
            addWarning(result, "SEM-FLT", problem, cmd.start, cmd.end, suggestion, { reasonId, params, stageIndex });
            break;
          }
        }
        warn("events.filter", {}, "SEM-FLT");
    }
  }
}
