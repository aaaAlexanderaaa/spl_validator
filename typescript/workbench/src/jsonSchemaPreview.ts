// Role: Zero-DOM pure pseudo-JSON schema preview formatter and output-schema tree view builder for @spl-validator/visuals.
import type {
  FlattenedOutputKey,
  JsonSchemaNode,
  JsonAssignmentSnapshot,
  OutputFieldSchema,
  Position,
  ValidationResult,
} from "@spl-validator/core";

export interface JsonSchemaFormatOptions {
  indent?: number;
  maxDepth?: number;
  maxLines?: number;
  singleLine?: boolean;
}

export interface JsonSchemaTreeEntry {
  field: string;
  schema: JsonSchemaNode;
  preview: string;
  compactPreview: string;
  flattenedKeys: FlattenedOutputKey[];
  propertyCount: number;
  hasDynamicKeys: boolean;
  start?: Position;
  end?: Position;
  expandedStart?: Position;
  expandedEnd?: Position;
  presence?: OutputFieldSchema["presence"];
  partialReasons?: string[];
}

export interface JsonSchemaTreeView {
  entries: JsonSchemaTreeEntry[];
  allFlattenedPaths: FlattenedOutputKey[];
  finalFields: OutputFieldSchema[];
  /** Indexed by structured identity, never display text. */
  byPathId?: ReadonlyMap<string, FlattenedOutputKey>;
  assignmentSnapshots?: readonly JsonAssignmentSnapshot[];
}

function clipInline(s: string, max: number): string {
  const clean = s.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function hasDynamicRecursive(node: JsonSchemaNode, depth = 0, maxDepth = 16): boolean {
  if (depth >= maxDepth) return false;
  if (node.kind === "object") {
    if (node.hasDynamicKeys) return true;
    return node.properties.some((p) => Boolean(p.dynamic) || hasDynamicRecursive(p.value, depth + 1, maxDepth));
  }
  if (node.kind === "array") {
    return node.items.some((it) => hasDynamicRecursive(it, depth + 1, maxDepth));
  }
  if (node.kind === "union") {
    return node.variants.some((v) => hasDynamicRecursive(v, depth + 1, maxDepth));
  }
  return false;
}

export function formatJsonSchemaPreview(
  node: JsonSchemaNode,
  options?: JsonSchemaFormatOptions,
): string {
  const indentSize = Math.max(0, options?.indent ?? 2);
  const maxDepth = Math.max(1, options?.maxDepth ?? 12);
  const singleLine = options?.singleLine ?? false;

  const render = (curr: JsonSchemaNode, depth: number): string => {
    const pad = " ".repeat(depth * indentSize);
    const childPad = " ".repeat((depth + 1) * indentSize);

    switch (curr.kind) {
      case "literal": {
        if (curr.valueType === "string") return JSON.stringify(String(curr.value ?? ""));
        if (curr.valueType === "null") return "null";
        return String(curr.value);
      }
      case "field":
        return `<${curr.field}>`;
      case "expr":
        return `<expr: ${singleLine ? clipInline(curr.expr, 48) : curr.expr}>`;
      case "unknown":
        return curr.reason ? `<unknown: ${curr.reason}>` : "<unknown>";
      case "union": {
        if (!curr.variants.length) return "<unknown>";
        return curr.variants.map((v) => render(v, depth)).join(" | ");
      }
      case "array": {
        if (depth >= maxDepth) return "[ ... ]";
        if (curr.items.length === 0) return "[]";
        if (singleLine) {
          const inner = curr.items.map((it) => render(it, depth + 1)).join(", ");
          return curr.homogeneous ? `[${inner}, ...]` : `[${inner}]`;
        }
        const lines = curr.items.map((it) => `${childPad}${render(it, depth + 1)}`);
        if (curr.homogeneous) lines.push(`${childPad}...`);
        return `[\n${lines.join(",\n")}\n${pad}]`;
      }
      case "object": {
        if (depth >= maxDepth) return "{ ... }";
        if (curr.properties.length === 0) return curr.hasDynamicKeys ? "{ ... }" : "{}";
        const entries = curr.properties.map((prop) => {
          const rawKey = prop.dynamic ? `[${prop.key}]` : JSON.stringify(prop.key);
          const optMark = prop.optional ? "?" : "";
          const valStr = render(prop.value, depth + 1);
          return `${rawKey}${optMark}: ${valStr}`;
        });
        if (singleLine) return `{ ${entries.join(", ")} }`;
        return `{\n${entries.map((e) => `${childPad}${e}`).join(",\n")}\n${pad}}`;
      }
    }
  };

  const rendered = render(node, 0);
  if (!singleLine && options?.maxLines && options.maxLines > 0) {
    const lines = rendered.split("\n");
    if (lines.length > options.maxLines) {
      const extra = lines.length - options.maxLines;
      return [...lines.slice(0, options.maxLines), `// ... (+${extra} lines)`].join("\n");
    }
  }
  return rendered;
}

export function buildJsonSchemaTree(
  result: ValidationResult,
  options?: JsonSchemaFormatOptions,
): JsonSchemaTreeView {
  const output = result.outputSchema;
  if (!output) {
    return { entries: [], allFlattenedPaths: [], finalFields: [] };
  }

  const entries: JsonSchemaTreeEntry[] = [];
  for (const field of output.jsonFields) {
    if (!field.schema) continue;
    const propertyCount =
      field.schema.kind === "object"
        ? field.schema.properties.length
        : field.schema.kind === "array"
          ? field.schema.items.length
          : 0;
    entries.push({
      field: field.field,
      schema: field.schema,
      preview: formatJsonSchemaPreview(field.schema, { ...options, singleLine: false }),
      compactPreview: formatJsonSchemaPreview(field.schema, { ...options, singleLine: true }),
      flattenedKeys: field.flattenedKeys,
      propertyCount,
      hasDynamicKeys: hasDynamicRecursive(field.schema),
      presence: field.presence,
      partialReasons: field.partialReasons,
      expandedStart: field.expandedStart,
      expandedEnd: field.expandedEnd,
      ...(field.start ? { start: field.start } : {}),
      ...(field.end ? { end: field.end } : {}),
    });
  }

  return {
    entries,
    allFlattenedPaths: output.allFlattenedPaths,
    finalFields: output.fields,
    byPathId: new Map(output.allFlattenedPaths.map(key => [key.pathId, key])),
    assignmentSnapshots: output.assignmentSnapshots,
  };
}

export function buildEvalJsonMeta(
  schema?: JsonSchemaNode,
): { jsonPreview?: string; jsonPreviewCompact?: string; jsonSchema?: JsonSchemaNode } {
  if (!schema) return {};
  return {
    jsonPreview: formatJsonSchemaPreview(schema, { singleLine: false }),
    jsonPreviewCompact: formatJsonSchemaPreview(schema, { singleLine: true }),
    jsonSchema: schema,
  };
}
