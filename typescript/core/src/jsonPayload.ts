// Role: Backward-compatible JSON 1.0 projection with additional diagnostic and source identities.
import type { Pipeline } from "./ast.js";
import type { ValidationResult, ValidationIssue } from "./models/result.js";
import { OUTPUT_JSON_SCHEMA_VERSION, PACKAGE_VERSION } from "./contract.js";
import { groupWarnings, parseWarningGroups } from "./warningGroups.js";

function issueToJson(issue: ValidationIssue) {
  return {
    code: issue.code,
    reasonId: issue.reasonId,
    params: issue.params,
    scopeId: issue.scopeId,
    stageId: issue.stageId,
    stageIndex: issue.stageIndex,
    start: issue.start,
    end: issue.end,
    expandedStart: issue.expandedStart,
    expandedEnd: issue.expandedEnd,
    profile: issue.profile,
    message: issue.message,
    line: issue.start.line,
    column: issue.start.column,
    suggestion: issue.suggestion,
  };
}

export interface ValidationJsonOptions {
  warningGroups?: string;
  debugAst?: unknown;
}

export function buildValidationJsonDict(
  result: ValidationResult, options?: ValidationJsonOptions,
): Record<string, unknown>;
export function buildValidationJsonDict(
  result: ValidationResult, pipeline: Pipeline | null | undefined, options?: ValidationJsonOptions,
): Record<string, unknown>;
export function buildValidationJsonDict(
  result: ValidationResult, pipelineOrOptions?: Pipeline | ValidationJsonOptions | null, legacy?: ValidationJsonOptions,
): Record<string, unknown> {
  const options = legacy ?? (pipelineOrOptions && !("commands" in pipelineOrOptions) ? pipelineOrOptions : undefined);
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

  // Leading comments are not editor wrappers. Keep this submit risk in the default CLI view.
  if (/^(?:optimization|opt)$/i.test(advice.trim())) {
    filteredWarnings.push(...result.warnings.filter(w => w.reasonId === "source.leadingComment"));
  }
  const output: Record<string, unknown> = {
    profile: result.profile,
    dialect: "classic",
    ...(result.incomplete ? { incomplete: true } : {}),
    diagnostics: result.diagnostics,
    output_schema_version: OUTPUT_JSON_SCHEMA_VERSION,
    package_version: PACKAGE_VERSION,
    valid: result.is_valid,
    errors: result.errors.map(issueToJson),
    warnings: filteredWarnings.map(issueToJson),
  };

  if (result.macroExpansion && (result.macroExpansion.didExpand || result.macroExpansion.expansions.length > 0)) {
    output.macro_expansion = {
      did_expand: result.macroExpansion.didExpand,
      partial: result.macroExpansion.partial,
      span_map: result.macroExpansion.spanMap,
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
      branch_stages: result.lineage.branchStages,
      partial_reasons: result.lineage.partialReasons,
      output_origins: result.lineage.outputOrigins,
      stages: result.lineage.stages.map((s) => ({
        stage_index: s.stageIndex,
        scope_id: s.scopeId,
        start: s.start,
        end: s.end,
        expanded_start: s.expandedStart,
        expanded_end: s.expandedEnd,
        presence: s.presence,
        active_value_ids: s.activeValueIds,
        partial_reasons: s.partialReasons,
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

  if (result.outputSchema) {
    output.output_schema = result.outputSchema;
  }

  if (options?.debugAst !== undefined) {
    output.debug = { ast: options.debugAst };
  }

  return output;
}
