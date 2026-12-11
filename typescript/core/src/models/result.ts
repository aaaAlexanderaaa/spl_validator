import type { Pipeline } from "../ast.js";
import type { Position } from "../tokens.js";
import type { MacroExpansionResult } from "../macros/expander.js";
import type { FieldLineageGraph } from "../analyzer/lineageTypes.js";
import type { AutoFixEdit } from "../analyzer/autofix.js";
import type { ConfOverrideEntry } from "../confLayer.js";
import type { FilterStageSummary } from "../analyzer/filterTree.js";
import type { OptimizationAdvice } from "../analyzer/optimizer.js";

export const Severity = {
  ERROR: "error",
  WARNING: "warning",
  INFO: "info",
} as const;

export type Severity = (typeof Severity)[keyof typeof Severity];

export interface ValidationIssue {
  severity: Severity;
  code: string;
  message: string;
  start: Position;
  end: Position;
  suggestion?: string;
  /** Optional span in expanded SPL when the issue originated inside an expanded macro. */
  expandedStart?: Position;
  expandedEnd?: Position;
}

export interface ValidationResult {
  spl: string;
  is_valid: boolean;
  issues: ValidationIssue[];
  ast: Pipeline | null;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  infos: ValidationIssue[];
  /** Lexer input after map/markdown preprocessing (matches Python `_lex_spl`). */
  _lexSpl?: string;
  /** Macro expansion trace and span mappings when macro expansion ran. */
  macroExpansion?: MacroExpansionResult;
  /** Pipeline stage-by-stage field lineage graph and root origin traces. */
  lineage?: FieldLineageGraph;
  /** Deterministic span-anchored AutoFix edits for the original query. */
  fixes?: AutoFixEdit[];
  /** Effective limits.conf values applied during validation (`stanza.key -> value`). */
  effectiveLimits?: Record<string, number>;
  /** Active local .conf overrides that differ from the official default baseline. */
  confOverrides?: ConfOverrideEntry[];
  /** Boolean filter AST trees and row-pruning summaries per filter stage. */
  filterStages?: FilterStageSummary[];
  /** Actionable performance, efficiency, and reliability optimization advice. */
  optimizations?: OptimizationAdvice[];
}

export function createValidationResult(spl: string): ValidationResult {
  return {
    spl,
    is_valid: true,
    issues: [],
    ast: null,
    errors: [],
    warnings: [],
    infos: [],
  };
}

export function addError(
  result: ValidationResult,
  code: string,
  message: string,
  start: Position,
  end: Position,
  suggestion?: string,
): void {
  const issue: ValidationIssue = {
    severity: Severity.ERROR,
    code,
    message,
    start,
    end,
    suggestion,
  };
  result.issues.push(issue);
  result.errors.push(issue);
  result.is_valid = false;
}

export function addWarning(
  result: ValidationResult,
  code: string,
  message: string,
  start: Position,
  end: Position,
  suggestion?: string,
): void {
  const issue: ValidationIssue = {
    severity: Severity.WARNING,
    code,
    message,
    start,
    end,
    suggestion,
  };
  result.issues.push(issue);
  result.warnings.push(issue);
}

export function addInfo(
  result: ValidationResult,
  code: string,
  message: string,
  start: Position,
  end: Position,
): void {
  const issue: ValidationIssue = {
    severity: Severity.INFO,
    code,
    message,
    start,
    end,
  };
  result.issues.push(issue);
  result.infos.push(issue);
}
