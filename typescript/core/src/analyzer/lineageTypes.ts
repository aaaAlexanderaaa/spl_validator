// Role: Type definitions for the SPL pipeline field-lineage graph and provenance traces.
import type { Position } from "../tokens.js";

export type StageCategory = "generating" | "streaming" | "transforming" | "orchestrating";
export type DataShape = "events" | "table" | "timeseries";
export type FieldAction =
  | "source"
  | "created"
  | "modified"
  | "renamed"
  | "extracted"
  | "enriched"
  | "aggregated"
  | "grouped"
  | "passthrough"
  | "dropped"
  | "missing";

export type FieldPresence = "must" | "may" | "absent" | "unknown";

export interface FieldNode {
  /** Scoped value version; repeated assignments never share a node id. */
  valueId?: string;
  scopeId?: string;
  localStageIndex?: number;
  assignmentIndex?: number;
  writeIndex?: number;
  presence?: FieldPresence;
  multivalue?: boolean;
  partialReasons?: string[];
  id: string;
  stageIndex: number;
  field: string;
  action: FieldAction;
  expression?: string;
  sourceDetail?: string;
}

export interface LineageEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  fromStage: number;
  toStage: number;
  fromField: string;
  toField: string;
  kind: "passthrough" | "eval" | "rename" | "extract" | "lookup" | "aggregate" | "group_by" | "drop";
  label?: string;
}

export interface StageLineage {
  scopeId?: string;
  expandedStart?: Position;
  expandedEnd?: Position;
  knownIn?: boolean;
  knownOut?: boolean;
  presence?: Record<string, FieldPresence>;
  activeValueIds?: Record<string, string>;
  readValueIds?: string[];
  writeValueIds?: string[];
  branchScopes?: string[];
  branchReads?: Array<{ scopeId: string; fields: string[] }>;
  cardinality?: "preserve" | "reduce" | "expand" | "unknown";
  order?: "preserve" | "sorted" | "unknown";
  sortKeyIn?: string;
  sortKeyOut?: string;
  opaque?: string;
  partialReasons?: string[];
  stageIndex: number;
  command: string;
  canonicalCommand: string;
  category: StageCategory;
  dataShape: DataShape;
  snippet: string;
  start: Position;
  end: Position;
  reads: string[];
  writes: string[];
  dropped: string[];
  activeFields: string[];
  dropsUnmentioned: boolean;
}

export interface FieldOriginStep {
  scopeId?: string;
  valueId?: string;
  assignmentIndex?: number;
  inputValueIds?: string[];
  stageIndex: number;
  command: string;
  action: FieldAction;
  inputs: string[];
  detail?: string;
}

export interface FieldOriginTrace {
  field: string;
  rootFields: string[];
  externalSources: string[];
  finalStage: number;
  steps: FieldOriginStep[];
}

export interface LineageDiagnostic {
  scopeId?: string;
  expandedStart?: Position;
  expandedEnd?: Position;
  droppedByScope?: string;
  code: string;
  field: string;
  stageIndex: number;
  command: string;
  droppedByStage?: number;
  droppedByCommand?: string;
  message: string;
  suggestion: string;
  start: Position;
  end: Position;
}

export interface FieldLineageGraph {
  branchStages?: Record<string, StageLineage[]>;
  partialReasons?: string[];
  stages: StageLineage[];
  nodes: FieldNode[];
  edges: LineageEdge[];
  finalFields: string[];
  outputOrigins: Record<string, FieldOriginTrace>;
  diagnostics: LineageDiagnostic[];
}
