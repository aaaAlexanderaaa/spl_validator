// Role: Backward-compatible result objects and typed evidence carried from rules to diagnostic cards.
import type { Pipeline } from "../ast.js";
import type { Position } from "../tokens.js";
import type { MacroExpansionResult } from "../macros/expander.js";
import type { FieldLineageGraph } from "../analyzer/lineageTypes.js";
import type { AutoFixEdit } from "../analyzer/autofix.js";
import type { ConfOverrideEntry } from "../confLayer.js";
import type { FilterStageSummary } from "../analyzer/filterTree.js";
import type { OptimizationAdvice } from "../analyzer/optimizer.js";
import type { OutputSchemaSummary } from "../analyzer/outputSchemaTypes.js";
import type { DiagnosticGroup } from "../diagnosticsCatalog.js";
import { defaultReason } from "../diagnostics/reasons.js";

export const Severity = Object.freeze({
  ERROR: "error",
  WARNING: "warning",
  INFO: "info",
} as const);

export type Severity = (typeof Severity)[keyof typeof Severity];

/** Structured substitution values, never parsed back out of translated prose. */
export interface DiagnosticParams {
  command?: string;
  field?: string;
  fields?: readonly string[];
  target?: string;
  key?: string;
  value?: number | string;
  limit?: number;
  baseline?: number;
  unit?: string;
  source?: string;
  count?: number;
  requested?: number;
  conflict?: number;
  unknownStageIndex?: number;
  dropStageIndex?: number;
  droppedByCommand?: string;
  filterStageIndex?: number;
  subsearchMaxout?: number;
  maxResultRows?: number;
  maxOpenTxn?: number;
  maxOpenEvents?: number;
  fieldCount?: number;
  referenceCount?: number;
  available?: readonly string[];
  readVersions?: readonly string[];
  explicit?: boolean;
  bounded?: boolean;
  minimum?: number;
  maximum?: number;
  consequence?: "truncate" | "spill" | "stopAdding" | "evict" | "cap";
  [name: string]: string | number | boolean | readonly string[] | readonly number[] | undefined;
}

export interface DiagnosticDetails {
  reasonId: string;
  params?: DiagnosticParams;
  scopeId?: string;
  stageIndex?: number;
  /** Half-open UTF-16 coordinates before mapping to the caller's text. */
  expandedStart?: Position;
  expandedEnd?: Position;
}

/** Optional on inputs to support legacy callers. validate() fills these fields before returning. */
export interface DiagnosticIdentity extends Partial<DiagnosticDetails> {
  stageId?: string;
  profile?: "10.4.4" | "10.0";
}

export interface ValidationIssue extends DiagnosticIdentity {
  severity: Severity;
  code: string;
  message: string;
  start: Position;
  end: Position;
  suggestion?: string;
}

export interface ValidationResult {
  spl: string;
  is_valid: boolean;
  issues: ValidationIssue[];
  ast: Pipeline | null;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  infos: ValidationIssue[];
  profile?: DiagnosticIdentity["profile"];
  incomplete?: boolean;
  /** Canonical cards including optimization advice. Raw legacy channels remain available. */
  diagnostics?: DiagnosticGroup[];
  /** Lexer input after map/markdown preprocessing. */
  _lexSpl?: string;
  macroExpansion?: MacroExpansionResult;
  lineage?: FieldLineageGraph;
  fixes?: AutoFixEdit[];
  /** Effective limits.conf values applied during validation (stanza.key -> value). */
  effectiveLimits?: Record<string, number>;
  confOverrides?: ConfOverrideEntry[];
  filterStages?: FilterStageSummary[];
  optimizations?: OptimizationAdvice[];
  outputSchema?: OutputSchemaSummary;
}

export function createValidationResult(spl: string): ValidationResult {
  return { spl, is_valid: true, issues: [], ast: null, errors: [], warnings: [], infos: [] };
}

function record(
  result: ValidationResult, severity: Severity, code: string, message: string,
  start: Position, end: Position, suggestion?: string, details?: DiagnosticDetails,
): void {
  const issue: ValidationIssue = {
    severity, code, message, start, end,
    ...(suggestion !== undefined ? { suggestion } : {}),
    reasonId: details?.reasonId ?? defaultReason(code, severity),
    params: details?.params ?? {},
    ...(details?.scopeId !== undefined ? { scopeId: details.scopeId } : {}),
    ...(details?.stageIndex !== undefined ? { stageIndex: details.stageIndex } : {}),
    ...(details?.expandedStart && details.expandedEnd
      ? { expandedStart: details.expandedStart, expandedEnd: details.expandedEnd } : {}),
  };
  result.issues.push(issue);
  if (severity === Severity.ERROR) {
    result.errors.push(issue);
    result.is_valid = false;
  } else if (severity === Severity.WARNING) {
    result.warnings.push(issue);
  } else {
    result.infos.push(issue);
  }
}

export function addError(
  result: ValidationResult, code: string, message: string, start: Position, end: Position,
  suggestion?: string, details?: DiagnosticDetails,
): void {
  record(result, Severity.ERROR, code, message, start, end, suggestion, details);
}

export function addWarning(
  result: ValidationResult, code: string, message: string, start: Position, end: Position,
  suggestion?: string, details?: DiagnosticDetails,
): void {
  record(result, Severity.WARNING, code, message, start, end, suggestion, details);
}

export function addInfo(
  result: ValidationResult, code: string, message: string, start: Position, end: Position,
  details?: DiagnosticDetails,
): void {
  record(result, Severity.INFO, code, message, start, end, undefined, details);
}
