// Role: Bounded immutable copying, structural equality and branch unions for schema values.
import type { Position } from "../tokens.js";
import { DEFAULT_MAX_SCHEMA_DEPTH, DEFAULT_MAX_SCHEMA_NODES } from "./outputSchemaTypes.js";
import type { JsonObjectProperty, JsonSchemaNode } from "./outputSchemaTypes.js";

export interface NodeBudget {
  remaining: number;
}

export interface PathArgSpec {
  key: string;
  dynamic: boolean;
}

export interface SourceSpan {
  start?: Position;
  end?: Position;
}

export function createBudget(maxNodes = DEFAULT_MAX_SCHEMA_NODES): NodeBudget {
  return { remaining: Number.isFinite(maxNodes) ? Math.max(0, Math.floor(maxNodes)) : DEFAULT_MAX_SCHEMA_NODES };
}

export function checkBudget(budget: NodeBudget, depth: number, maxDepth: number): JsonSchemaNode | undefined {
  if (depth >= maxDepth) return { kind: "unknown", reason: "max_depth_exceeded" };
  if (budget.remaining <= 0) return { kind: "unknown", reason: "node_budget_exceeded" };
  budget.remaining -= 1;
  return undefined;
}

export function partial(node: JsonSchemaNode, ...reasons: string[]): JsonSchemaNode {
  if (!reasons.length) return node;
  return { ...node, partialReasons: [...new Set([...(node.partialReasons ?? []), ...reasons])] };
}

export function cloneJsonSchemaNode(
  node: JsonSchemaNode,
  budget: NodeBudget,
  depth = 0,
  maxDepth = DEFAULT_MAX_SCHEMA_DEPTH,
  viaField?: string,
): JsonSchemaNode {
  const limit = checkBudget(budget, depth, maxDepth);
  if (limit) return limit;
  const via = viaField === undefined ? {} : { viaField };
  const copy = (child: JsonSchemaNode) => cloneJsonSchemaNode(child, budget, depth + 1, maxDepth);
  const children = (nodes: JsonSchemaNode[]) => {
    const items: JsonSchemaNode[] = [];
    for (const child of nodes) {
      items.push(copy(child));
      if (budget.remaining <= 0 && items.length < nodes.length) {
        items.push({ kind: "unknown", reason: "node_budget_exceeded" });
        break;
      }
    }
    return items;
  };
  switch (node.kind) {
    case "object": {
      const properties: JsonObjectProperty[] = [];
      for (const property of node.properties) {
        properties.push({ ...property, value: copy(property.value) });
        if (budget.remaining <= 0 && properties.length < node.properties.length) {
          return partial({ ...node, properties, ...via }, "node_budget_exceeded");
        }
      }
      return { ...node, properties, ...via };
    }
    case "array":
      return { ...node, items: children(node.items), ...via };
    case "field":
      return node.originFields ? { ...node, originFields: [...node.originFields] } : { ...node };
    case "expr":
      return { ...node, refs: [...node.refs] };
    case "union":
      return { ...node, variants: children(node.variants) };
    case "literal":
    case "unknown":
      return { ...node };
  }
}

export function nodesStructurallyEqual(a: JsonSchemaNode, b: JsonSchemaNode, depth = 0): boolean {
  if (depth > DEFAULT_MAX_SCHEMA_DEPTH || a.kind !== b.kind || Boolean(a.nullable) !== Boolean(b.nullable)) {
    return false;
  }
  if (a.partialReasons?.join("\0") !== b.partialReasons?.join("\0")) return false;
  switch (a.kind) {
    case "literal":
      return b.kind === "literal" && a.valueType === b.valueType && Object.is(a.value, b.value);
    case "field":
      return b.kind === "field" && a.field === b.field && a.originFields?.join("\0") === b.originFields?.join("\0");
    case "expr":
      return b.kind === "expr" && a.expr === b.expr;
    case "unknown":
      return b.kind === "unknown" && a.reason === b.reason;
    case "array":
      return b.kind === "array" && Boolean(a.homogeneous) === Boolean(b.homogeneous) &&
        Boolean(a.multivalue) === Boolean(b.multivalue) && a.items.length === b.items.length &&
        a.items.every((it, idx) => nodesStructurallyEqual(it, b.items[idx]!, depth + 1));
    case "object":
      if (b.kind !== "object" || a.properties.length !== b.properties.length) return false;
      if (Boolean(a.hasDynamicKeys) !== Boolean(b.hasDynamicKeys)) return false;
      return a.properties.every((p, idx) => {
        const bp = b.properties[idx]!;
        return (
          p.key === bp.key && p.conversion === bp.conversion &&
          Boolean(p.dynamic) === Boolean(bp.dynamic) &&
          Boolean(p.optional) === Boolean(bp.optional) &&
          nodesStructurallyEqual(p.value, bp.value, depth + 1)
        );
      });
    case "union":
      return b.kind === "union" && a.variants.length === b.variants.length &&
        a.variants.every((v, idx) => nodesStructurallyEqual(v, b.variants[idx]!, depth + 1));
  }
}

function dedupeVariants(variants: JsonSchemaNode[]): JsonSchemaNode[] {
  const unique: JsonSchemaNode[] = [];
  for (const variant of variants) {
    const alternatives = variant.kind === "union" ? variant.variants : [variant];
    for (const item of alternatives) {
      if (!unique.some((u) => nodesStructurallyEqual(u, item))) unique.push(item);
    }
  }
  return unique;
}

type JsonObject = Extract<JsonSchemaNode, { kind: "object" }>;

export function mergeObjectNodes(
  objects: JsonObject[],
  budget: NodeBudget,
  depth = 0,
  maxDepth = DEFAULT_MAX_SCHEMA_DEPTH,
  stageIndex?: number,
): JsonSchemaNode {
  if (objects.length === 1) return cloneJsonSchemaNode(objects[0]!, budget, depth, maxDepth);
  const limit = checkBudget(budget, depth, maxDepth);
  if (limit) return limit;
  const groups = new Map<string, { first: JsonObjectProperty; values: JsonSchemaNode[]; optional: boolean }>();
  for (const object of objects) {
    for (const prop of object.properties) {
      const id = (prop.dynamic ? "D:" : "S:") + prop.key;
      const group = groups.get(id) ?? { first: prop, values: [], optional: false };
      group.optional ||= Boolean(prop.optional);
      group.values.push(prop.value);
      groups.set(id, group);
    }
  }

  const properties: JsonObjectProperty[] = [];
  const reasons = objects.flatMap((object) => object.partialReasons ?? []);
  for (const { first, values, optional } of groups.values()) {
    properties.push({
      ...first,
      ...(optional || values.length < objects.length ? { optional: true } : {}),
      value: mergeJsonNodes(values, budget, depth + 1, maxDepth, stageIndex),
    });
    if (budget.remaining <= 0 && properties.length < groups.size) {
      reasons.push("node_budget_exceeded");
      break;
    }
  }
  return partial({
    kind: "object", properties,
    ...(objects.some((object) => object.hasDynamicKeys) ? { hasDynamicKeys: true } : {}),
    ...(objects.some((object) => object.nullable) ? { nullable: true } : {}),
    ...(stageIndex !== undefined ? { stageIndex } : {}),
  }, ...reasons);
}

export function mergeJsonNodes(
  nodes: JsonSchemaNode[],
  budget: NodeBudget,
  depth = 0,
  maxDepth = DEFAULT_MAX_SCHEMA_DEPTH,
  stageIndex?: number,
): JsonSchemaNode {
  if (!nodes.length) return { kind: "unknown", reason: "empty_branch" };
  const unique = dedupeVariants(nodes);
  const objects = unique.filter((n): n is JsonObject => n.kind === "object");
  if (unique.length === 1) return cloneJsonSchemaNode(unique[0]!, budget, depth, maxDepth);
  if (unique.length === objects.length) return mergeObjectNodes(objects, budget, depth, maxDepth, stageIndex);
  const limit = checkBudget(budget, depth, maxDepth);
  if (limit) return limit;
  const variants: JsonSchemaNode[] = [];
  if (objects.length) variants.push(mergeObjectNodes(objects, budget, depth + 1, maxDepth, stageIndex));
  for (const other of unique) {
    if (other.kind === "object") continue;
    const copied = cloneJsonSchemaNode(other, budget, depth + 1, maxDepth);
    variants.push(copied);
    if (copied.kind === "unknown" && copied.reason === "node_budget_exceeded") break;
  }
  return partial({
    kind: "union", variants,
    ...(nodes.some((node) => node.nullable) ? { nullable: true } : {}),
  }, ...nodes.flatMap((node) => node.partialReasons ?? []));
}
