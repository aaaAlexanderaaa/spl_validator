// Role: JSON output contracts, typed paths, provenance and half-open coordinate remapping.
import type { Position } from "../tokens.js";
import type { Registry } from "../registry.js";
import type { ProjectContext } from "../context.js";
import type { FieldLineageGraph } from "./lineageTypes.js";

export const DEFAULT_MAX_SCHEMA_DEPTH = 16;
export const DEFAULT_MAX_SCHEMA_NODES = 2000;

interface JsonSourceSpan {
  start?: Position;
  end?: Position;
  expandedStart?: Position;
  expandedEnd?: Position;
}

/** Nullable denotes a possible missing SPL value, not a JSON literal null. */
export type JsonSchemaNode = { nullable?: boolean; partialReasons?: string[] } & (
  | {
      kind: "object";
      properties: JsonObjectProperty[];
      hasDynamicKeys?: boolean;
      viaField?: string;
      stageIndex?: number;
    }
  | {
      kind: "array";
      items: JsonSchemaNode[];
      homogeneous?: boolean;
      /** True only for the legacy array-shaped view of an SPL multivalue. */
      multivalue?: boolean;
      viaField?: string;
      stageIndex?: number;
    }
  | {
      kind: "literal";
      valueType: "string" | "number" | "boolean" | "null";
      value: unknown;
    }
  | {
      kind: "field";
      field: string;
      originFields?: string[];
    }
  | {
      kind: "expr";
      expr: string;
      refs: string[];
    }
  | {
      kind: "union";
      variants: JsonSchemaNode[];
    }
  | {
      kind: "unknown";
      reason?: string;
    }
);

export interface JsonObjectProperty extends JsonSourceSpan {
  key: string;
  dynamic?: boolean;
  optional?: boolean;
  value: JsonSchemaNode;
  stageIndex?: number;
  /** Explicit or default conversion chosen by tojson. */
  conversion?: string;
}

/** The root is stored separately as rootField; segments never include it. */
export type JsonPathSegment =
  | { kind: "key"; key: string }
  | { kind: "dynamic"; expr: string }
  | { kind: "index"; index: number }
  | { kind: "each" };

export interface FlattenedOutputKey {
  rootField: string;
  /** Legacy display string. Never use it for deduplication. */
  path: string;
  segments: JsonPathSegment[];
  pathId: string;
  /** Another typed path has the same legacy display string. */
  collision?: boolean;
  leafKey: string;
  valueKind: JsonSchemaNode["kind"];
  refs: string[];
  literalValue?: unknown;
  optional?: boolean;
  dynamic?: boolean;
}

export interface JsonAssignmentSnapshot extends JsonSourceSpan {
  scopeId: string;
  stageIndex: number;
  assignmentIndex: number;
  field: string;
  valueId: string;
  /** A scalar overwrite deliberately has no schema. */
  schema?: JsonSchemaNode;
}

export interface OutputFieldSchema extends JsonSourceSpan {
  field: string;
  isJson: boolean;
  schema?: JsonSchemaNode;
  flattenedKeys: FlattenedOutputKey[];
  presence?: "must" | "may" | "absent" | "unknown";
  multivalue?: boolean;
  partialReasons?: string[];
}

export interface OutputSchemaSummary {
  fields: OutputFieldSchema[];
  jsonFields: OutputFieldSchema[];
  allFlattenedPaths: FlattenedOutputKey[];
  assignmentSnapshots?: JsonAssignmentSnapshot[];
  partialReasons?: string[];
}

export interface OutputSchemaOptions {
  registry?: Registry;
  context?: ProjectContext;
  lineage?: FieldLineageGraph;
  maxDepth?: number;
  maxNodes?: number;
}

export function isJsonSchemaValue(node: JsonSchemaNode | undefined): boolean {
  if (!node) return false;
  if (node.kind === "object") return true;
  if (node.kind === "array") return !node.multivalue || node.items.some(isJsonSchemaValue);
  if (node.kind === "union") return node.variants.some((v) => isJsonSchemaValue(v));
  return false;
}

export function collectNodeRefs(
  node: JsonSchemaNode,
  out: Set<string> = new Set(),
  depth = 0,
  maxDepth = DEFAULT_MAX_SCHEMA_DEPTH,
): string[] {
  const walk = (n: JsonSchemaNode, d: number): void => {
    if (d > maxDepth) return;
    if (n.kind === "field" && n.field) out.add(n.field);
    else if (n.kind === "expr") {
      for (const r of n.refs) if (r) out.add(r);
    }
    else if (n.kind === "object") for (const p of n.properties) walk(p.value, d + 1);
    else if (n.kind === "array") for (const it of n.items) walk(it, d + 1);
    else if (n.kind === "union") for (const v of n.variants) walk(v, d + 1);
  };
  walk(node, depth);
  return [...out];
}

export function remapOutputSchemaOffsets(
  summary: OutputSchemaSummary,
  remap: (offset: number, isEnd: boolean) => Position,
): void {
  // The final projection, assignment snapshots and earlier writes can share subtrees.
  const seen = new Set<JsonSchemaNode>();
  const mapSpan = (span: JsonSourceSpan) => {
    if (span.start && !span.expandedStart) {
      span.expandedStart = span.start;
      span.start = remap(span.start.offset, false);
    }
    if (span.end && !span.expandedEnd) {
      span.expandedEnd = span.end;
      span.end = span.start && span.end.offset === span.expandedStart?.offset
        ? span.start : remap(span.end.offset, true);
    }
  };
  const walk = (node: JsonSchemaNode): void => {
    if (seen.has(node)) return;
    seen.add(node);
    if (node.kind === "object") {
      for (const prop of node.properties) {
        mapSpan(prop);
        walk(prop.value);
      }
    } else if (node.kind === "array") node.items.forEach(walk);
    else if (node.kind === "union") node.variants.forEach(walk);
  };
  for (const entry of [...summary.fields, ...summary.jsonFields, ...(summary.assignmentSnapshots ?? [])]) {
    mapSpan(entry);
    if (entry.schema) walk(entry.schema);
  }
}
