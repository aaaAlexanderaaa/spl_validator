// Role: Derive the compatibility field-flow view and schema/availability diagnostics from transfer facts.
import type { Pipeline } from "../ast.js";
import { addError, addWarning, type ValidationResult } from "../models/result.js";
import {
  fieldTransferFor, type FieldTransfer, type MissingRead, type TransferOptions, type TransferStage,
} from "./fieldTransfer.js";

export interface FieldFlowStage {
  index: number;
  command: string;
  known_in: boolean;
  known_out: boolean;
  fields_in: ReadonlySet<string>;
  fields_out: ReadonlySet<string>;
  referenced_fields: ReadonlySet<string>;
  added_fields: ReadonlySet<string>;
  removed_fields: ReadonlySet<string>;
  modified_fields: ReadonlySet<string>;
}

function withSchema(options: TransferOptions, schema?: Set<string> | null): TransferOptions {
  if (!schema) return options;
  const prior = options.context?.schemaFields;
  if (prior && prior.length === schema.size && prior.every((f) => schema.has(f))) return options;
  return { ...options, context: { ...options.context, schemaFields: [...schema] } };
}

export function computeFieldFlow(
  pipeline: Pipeline, schemaFields?: Set<string> | null, conservativeUnknown = true, spl = "",
  options: TransferOptions = {},
): FieldFlowStage[] {
  const transfer = fieldTransferFor(pipeline, spl, withSchema({ ...options, conservativeUnknown }, schemaFields));
  return transfer.stages.map((s) => ({
    index: s.index, command: s.command.name,
    known_in: s.knownIn, known_out: s.knownOut,
    fields_in: new Set(s.before.keys()), fields_out: new Set(s.after.keys()),
    referenced_fields: new Set(s.reads),
    added_fields: new Set([...s.after.keys()].filter((f) => !s.before.has(f))),
    removed_fields: new Set(s.dropped),
    modified_fields: new Set(s.writes.filter((w) => s.before.has(w.field) && w.action !== "passthrough").map((w) => w.field)),
  }));
}

interface TrackingOptions extends TransferOptions {
  schemaFields?: Set<string> | null;
  schemaMissingSeverity?: "error" | "warning";
  spl?: string;
}

function sequenceError(result: ValidationResult, stage: TransferStage, miss: MissingRead): boolean {
  if (miss.state !== "absent" || !stage.afterAggregation) return false;
  const { canonical, command, scopeId, index } = stage;
  const { field } = miss.value;
  const raw = field === "_raw" && ["rex", "spath", "regex"].includes(canonical);
  if (!raw && canonical !== "bin") return false;
  addError(result, raw ? "SPL010" : "SPL011",
    "'" + command.name + "' requires '" + field + "', which is not available after aggregation.",
    command.start, command.end, "Use a field retained by the aggregation, or recreate the field before this command.", {
      reasonId: raw ? "sequence.raw" : "sequence.bin", scopeId, stageIndex: index,
      params: { command: command.name, field, fields: [field],
        dropStageIndex: miss.droppedBy?.index, droppedByCommand: miss.droppedBy?.command },
    });
  return true;
}

function reportMissing(
  result: ValidationResult, stage: TransferStage, missing: MissingRead[], error: boolean,
): void {
  if (!missing.length) return;
  const fields = missing.map((m) => m.value.field).sort();
  const available = [...stage.before.keys()].sort((a, b) => (
    Number(a.startsWith("_")) - Number(b.startsWith("_")) || (a < b ? -1 : a > b ? 1 : 0)
  )).slice(0, 5);
  const suggestion = available.length ? "Available fields include: " + available.join(", ") + "..." : "Check the available fields.";
  const description = error ? "do not exist in the current dataset/schema" : "may not exist at this point";
  const message = fields.length > 1 ? fields.length + " fields " + description + ": " + fields.join(", ")
    : "Field '" + fields[0] + (error ? "' does not exist in the current dataset/schema." : "' may not exist. Check spelling.");
  const { command, scopeId, index } = stage;
  const unknownStageIndex = missing[0]!.unknownStageIndex;
  (error ? addError : addWarning)(result, "FLD001", message, command.start, command.end, suggestion, {
    reasonId: missing[0]!.droppedBy ? "field.dropped" : error ? "field.missing" : "field.maybeMissing",
    scopeId, stageIndex: index,
    params: { command: command.name, fields, count: fields.length, available, unknownStageIndex,
      dropStageIndex: missing[0]!.droppedBy?.index, droppedByCommand: missing[0]!.droppedBy?.command,
      ...(fields.length === 1 ? { field: fields[0] } : {}) },
  });
}

export function trackFields(pipeline: Pipeline, result: ValidationResult, options: TrackingOptions = {}): void {
  const opts = withSchema(options, options.schemaFields);
  const strict = opts.context?.schemaFields !== undefined && options.schemaMissingSeverity !== "warning";
  const first = fieldTransferFor(pipeline, options.spl ?? result._lexSpl ?? result.spl, opts);
  const pending: FieldTransfer[] = [first];
  while (pending.length) {
    const transfer = pending.pop()!;
    for (const stage of transfer.stages) {
      for (const child of stage.branches) pending.push(child);
      const errors: MissingRead[] = [];
      const warnings: MissingRead[] = [];
      for (const miss of stage.missing) {
        const name = miss.value.field;
        if (!name || name.includes("*") || name.includes("<<") || name.startsWith("$") || name.startsWith("`")) continue;
        if (stage.index === 0 && stage.category === "generating" && miss.state === "unknown") continue;
        if (sequenceError(result, stage, miss)) continue;
        if (strict && miss.droppedBy) reportMissing(result, stage, [miss], true);
        else if (strict && miss.state === "absent") errors.push(miss);
        else if (!miss.droppedBy) warnings.push(miss); // Proven removals already have LIN001 evidence.
      }
      reportMissing(result, stage, errors, true);
      reportMissing(result, stage, warnings, false);
    }
  }
}
