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

export interface FieldNode {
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
  stages: StageLineage[];
  nodes: FieldNode[];
  edges: LineageEdge[];
  finalFields: string[];
  outputOrigins: Record<string, FieldOriginTrace>;
  diagnostics: LineageDiagnostic[];
}
