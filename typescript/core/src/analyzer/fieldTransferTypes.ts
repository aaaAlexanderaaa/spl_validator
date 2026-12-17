// Role: Per-request, scoped field/value contracts shared by diagnostics, lineage, schema and optimizations.
import type { Aggregation, Command } from "../ast.js";
import type { ProjectContext } from "../context.js";
import type { Assignment } from "../parser/expressionTypes.js";
import type { Registry } from "../registry.js";
import type { DataShape, FieldAction, FieldLineageGraph, StageCategory } from "./lineageTypes.js";

export interface FieldValue {
  valueId: string;
  field: string;
  presence: "must" | "may" | "unknown";
  constant?: unknown;
  multivalue?: boolean;
  jsonKind?: "object" | "array";
  partialReasons?: string[];
}

export interface TojsonFields {
  outputField: string;
  includeInternal: boolean;
  fields: string[];
  types: Record<string, string>;
  defaultType: string;
  fillNull: boolean;
}

export interface FieldWrite extends FieldValue {
  action: FieldAction;
  inputs: FieldValue[];
  assignmentIndex?: number;
  assignment?: Assignment;
  inlineValues?: unknown[];
  aggregation?: Aggregation;
  tojson?: TojsonFields;
  lookup?: { outputNew: boolean };
  branch?: boolean;
  detail?: string;
  external?: string;
}

export type FieldMap = Map<string, FieldValue>;
export interface DropSite {
  scopeId: string;
  index: number;
  command: string;
}

export interface MissingRead {
  value: FieldValue;
  state: "absent" | "unknown";
  droppedBy?: DropSite;
  unknownStageIndex?: number;
}

export interface TransferStage {
  scopeId: string;
  index: number;
  command: Command;
  canonical: string;
  category: StageCategory;
  shape: DataShape;
  before: FieldMap;
  after: FieldMap;
  knownIn: boolean;
  knownOut: boolean;
  reads: string[];
  readValues: FieldValue[];
  writes: FieldWrite[];
  dropped: string[];
  missing: MissingRead[];
  branches: FieldTransfer[];
  branchReads?: Array<{ scopeId: string; fields: string[] }>;
  dropsUnmentioned: boolean;
  projection?: { exclude: boolean; patterns: string[] };
  renames?: Array<[string, string]>;
  opaque?: string;
  partialReasons?: string[];
  cardinality: "preserve" | "reduce" | "expand" | "unknown";
  order: "preserve" | "sorted" | "unknown";
  sortKeyIn?: string;
  sortKeyOut?: string;
  afterAggregation: boolean;
}

export interface FieldTransfer {
  scopeId: string;
  stages: TransferStage[];
  final: FieldMap;
  known: boolean;
  partialReasons?: string[];
}

export interface TransferOptions {
  registry?: Registry;
  context?: ProjectContext;
  lineage?: FieldLineageGraph;
  conservativeUnknown?: boolean;
}
