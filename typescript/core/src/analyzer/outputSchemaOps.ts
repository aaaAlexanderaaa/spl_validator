// Role: Immutable SPL1 JSON path reads and writes using the same segment kinds as flattened output.
import type { JsonObjectProperty, JsonPathSegment, JsonSchemaNode } from "./outputSchemaTypes.js";
import { checkBudget, mergeJsonNodes, partial } from "./outputSchemaMerge.js";
import type { NodeBudget, PathArgSpec, SourceSpan } from "./outputSchemaMerge.js";

type Segment = Exclude<JsonPathSegment, { kind: "dynamic" }>;
type Mutation = { mode: "delete" } | { mode: "set" | "append" | "extend"; value: JsonSchemaNode };

export interface PathContext {
  stageIndex: number;
  budget: NodeBudget;
  maxDepth: number;
}

/** Plain dots are separators only in path-aware functions. Exact slots never reparse a key. */
function parsePath(path: string, exact: boolean): Segment[] | undefined {
  if (exact) return [{ kind: "key", key: path }];
  const result: Segment[] = [];
  for (const part of path.split(".")) {
    if (!part) return undefined;
    const key = part.match(/^[^{}]*/)?.[0] ?? "";
    if (key) result.push({ kind: "key", key });
    else if (result.length) return undefined;
    let pos = key.length;
    while (pos < part.length) {
      if (part[pos] !== "{") return undefined;
      const end = part.indexOf("}", pos + 1);
      if (end < 0) return undefined;
      const raw = part.slice(pos + 1, end);
      if (!raw) result.push({ kind: "each" });
      else if (/^\d+$/.test(raw) && Number.isSafeInteger(Number(raw))) {
        result.push({ kind: "index", index: Number(raw) });
      } else return undefined;
      pos = end + 1;
    }
  }
  return result;
}

function missing(): JsonSchemaNode {
  return { kind: "literal", valueType: "null", value: null };
}

export function readJsonPath(
  root: JsonSchemaNode,
  path: PathArgSpec,
  exact: boolean,
  ctx: PathContext,
): JsonSchemaNode {
  if (path.dynamic) return { kind: "unknown", reason: "dynamic_json_path" };
  const segments = parsePath(path.key, exact);
  if (!segments) return { kind: "unknown", reason: "unsupported_json_path" };
  const read = (node: JsonSchemaNode, at: number): JsonSchemaNode => {
    if (at >= ctx.maxDepth) return { kind: "unknown", reason: "max_depth_exceeded" };
    const segment = segments[at];
    if (!segment) return node;
    if (node.kind === "union") {
      return mergeJsonNodes(
        node.variants.map((v) => read(v, at)), ctx.budget, at, ctx.maxDepth, ctx.stageIndex,
      );
    }
    if (node.kind === "field" || node.kind === "expr" || node.kind === "unknown") {
      return { kind: "unknown", reason: "unknown_json_source" };
    }
    if (segment.kind === "key" && node.kind === "object") {
      const member = node.properties.find((p) => !p.dynamic && p.key === segment.key);
      if (!member && node.hasDynamicKeys) return { kind: "unknown", reason: "dynamic_json_path" };
      if (!member) return missing();
      const value = read(member.value, at + 1);
      return member.optional || node.nullable ? { ...value, nullable: true } : value;
    }
    if (segment.kind === "each" && node.kind === "array") {
      return { ...node, items: node.items.map((item) => read(item, at + 1)) };
    }
    if (segment.kind === "index" && node.kind === "array") {
      if (node.homogeneous) {
        const possible = mergeJsonNodes(node.items, ctx.budget, at + 1, ctx.maxDepth, ctx.stageIndex);
        return { ...read(possible, at + 1), nullable: true };
      }
      const item = node.items[segment.index];
      return item ? read(item, at + 1) : missing();
    }
    return missing();
  };
  return read(root, 0);
}

function updateLeaf(
  current: JsonSchemaNode | undefined,
  change: Mutation,
  stageIndex: number,
): JsonSchemaNode | undefined {
  if (change.mode === "delete") return undefined;
  if (change.mode === "set") return change.value;
  // append/extend operate on hits only, and wrap an existing scalar once.
  if (!current) return undefined;
  const array = current.kind === "array" ? current : undefined;
  const value = change.value;
  if (change.mode === "extend" && value.kind !== "array") {
    return partial(current, "json_extend_requires_array");
  }
  const extend = change.mode === "extend" && value.kind === "array" ? value : undefined;
  return {
    kind: "array",
    items: [...(array?.items ?? [current]), ...(extend?.items ?? [value])],
    ...(array?.homogeneous || extend?.homogeneous ? { homogeneous: true } : {}),
    stageIndex,
  };
}

function dynamicUpdate(
  node: JsonSchemaNode, key: string, change: Mutation, stageIndex: number, span: SourceSpan,
): JsonSchemaNode {
  if (node.kind !== "object") return partial(node, "dynamic_json_path");
  const properties = node.properties.map((p) => ({ ...p, optional: true }));
  if (change.mode === "set") {
    properties.push({ key, value: change.value, dynamic: true, optional: true, stageIndex, ...span });
  }
  return partial({ ...node, properties, hasDynamicKeys: true }, "dynamic_json_path");
}

export function changeJsonPath(
  root: JsonSchemaNode,
  path: PathArgSpec,
  exact: boolean,
  change: Mutation,
  span: SourceSpan,
  ctx: PathContext,
): JsonSchemaNode {
  const { stageIndex, maxDepth, budget } = ctx;
  if (path.dynamic) return dynamicUpdate(root, path.key, change, stageIndex, span);
  const segments = parsePath(path.key, exact);
  if (!segments) return partial(root, "unsupported_json_path");
  // Copy only the modified ancestors. Never mutate another assignment's value.
  const update = (node: JsonSchemaNode | undefined, at: number): JsonSchemaNode | undefined => {
    if (at >= maxDepth) return { kind: "unknown", reason: "max_depth_exceeded" };
    const segment = segments[at];
    if (!segment) return updateLeaf(node, change, stageIndex);
    if (node?.kind === "union") {
      const variants = node.variants.map((v) => update(v, at) ?? missing());
      return mergeJsonNodes(variants, budget, at, maxDepth, stageIndex);
    }
    if (segment.kind === "key") {
      const unverified = node?.kind === "field" || node?.kind === "expr";
      if (!node || unverified) {
        if (change.mode !== "set") return node;
        const limit = checkBudget(budget, at, maxDepth);
        if (limit) return limit;
        node = {
          kind: "object", properties: [], stageIndex,
          ...(node?.kind === "field" ? { viaField: node.field } : {}),
          ...(unverified ? { partialReasons: ["unknown_json_source"], nullable: true } : {}),
        };
      }
      // A scalar or an array in a required object slot is a conflict, not an empty object.
      if (node.kind !== "object") return node;
      const pos = node.properties.findIndex((p) => !p.dynamic && p.key === segment.key);
      const old = node.properties[pos];
      if (!old && (change.mode !== "set" || ["each", "index"].includes(segments[at + 1]?.kind))) return node;
      const value = update(old?.value, at + 1);
      if (value === old?.value) return node;
      const properties = [...node.properties];
      if (!value) properties.splice(pos, 1);
      else {
        const leaf = at + 1 === segments.length;
        const property: JsonObjectProperty = {
          ...old, key: segment.key, value,
          ...(leaf || !old ? { stageIndex, ...span } : {}),
        };
        if (leaf && change.mode === "set") delete property.optional;
        if (old) properties[pos] = property;
        else properties.push(property);
      }
      return { ...node, properties };
    }
    if (node?.kind !== "array") return node;
    if (segment.kind === "each") {
      const items = node.items.map((item) => update(item, at + 1)).filter((it): it is JsonSchemaNode => !!it);
      return { ...node, items };
    }
    if (node.homogeneous) return partial(node, "unknown_array_index");
    const old = node.items[segment.index];
    if (!old) return node;
    const items = [...node.items];
    const value = update(old, at + 1);
    if (value) items[segment.index] = value;
    else items.splice(segment.index, 1);
    return { ...node, items };
  };
  return update(root, 0) ?? missing();
}
