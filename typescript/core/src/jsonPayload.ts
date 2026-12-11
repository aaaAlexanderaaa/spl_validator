import type { Pipeline } from "./ast.js";
import type { ValidationResult, ValidationIssue } from "./models/result.js";
import { OUTPUT_JSON_SCHEMA_VERSION, PACKAGE_VERSION } from "./contract.js";
import { groupWarnings, parseWarningGroups } from "./warningGroups.js";

function issueToJson(issue: ValidationIssue) {
  return {
    code: issue.code,
    message: issue.message,
    line: issue.start.line,
    column: issue.start.column,
    suggestion: issue.suggestion,
  };
}

export function buildValidationJsonDict(
  result: ValidationResult,
  _pipeline: Pipeline | null,
  options?: {
    warningGroups?: string;
    debugAst?: unknown;
  },
): Record<string, unknown> {
  const advice = options?.warningGroups ?? "optimization";
  const enabled = parseWarningGroups(advice);
  const grouped = groupWarnings(result.warnings, enabled);
  const filteredWarnings = [
    ...grouped.limits,
    ...grouped.optimization,
    ...grouped.style,
    ...grouped.semantic,
    ...grouped.schema,
    ...grouped.diagnostic,
    ...grouped.other,
  ];

  const output: Record<string, unknown> = {
    output_schema_version: OUTPUT_JSON_SCHEMA_VERSION,
    package_version: PACKAGE_VERSION,
    valid: result.is_valid,
    errors: result.errors.map(issueToJson),
    warnings: filteredWarnings.map(issueToJson),
  };

  if (result.macroExpansion && (result.macroExpansion.didExpand || result.macroExpansion.expansions.length > 0)) {
    output.macro_expansion = {
      did_expand: result.macroExpansion.didExpand,
      expanded_spl: result.macroExpansion.expandedSpl,
      unexpanded_macros: result.macroExpansion.unexpandedMacros,
      expansions: result.macroExpansion.expansions.map((e) => ({
        id: e.id,
        macro_name: e.macroName,
        arity: e.arity,
        raw_call: e.rawCall,
        args: e.args,
        expanded_text: e.expandedText,
        depth: e.depth,
        status: e.status,
        orig_start: e.origStart,
        orig_end: e.origEnd,
        expanded_start: e.expandedStart,
        expanded_end: e.expandedEnd,
      })),
    };
  }

  if (result.lineage) {
    output.lineage = {
      final_fields: result.lineage.finalFields,
      output_origins: result.lineage.outputOrigins,
      stages: result.lineage.stages.map((s) => ({
        stage_index: s.stageIndex,
        command: s.command,
        category: s.category,
        data_shape: s.dataShape,
        reads: s.reads,
        writes: s.writes,
        dropped: s.dropped,
        active_fields: s.activeFields,
      })),
    };
  }

  if (result.fixes && result.fixes.length > 0) {
    output.autofix = result.fixes;
  }

  if (result.optimizations && result.optimizations.length > 0) {
    output.optimizations = result.optimizations;
  }

  if (result.filterStages && result.filterStages.length > 0) {
    output.filter_stages = result.filterStages;
  }

  if (options?.debugAst !== undefined) {
    output.debug = { ast: options.debugAst };
  }

  return output;
}
