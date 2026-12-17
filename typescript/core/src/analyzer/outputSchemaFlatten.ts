// Role: Stable typed JSON identities with backwards-compatible dot/array display strings.
import { DEFAULT_MAX_SCHEMA_DEPTH, collectNodeRefs, isJsonSchemaValue } from "./outputSchemaTypes.js";
import type { FlattenedOutputKey, JsonPathSegment, JsonSchemaNode } from "./outputSchemaTypes.js";

/** Also run across fields: root "a.b" + key "c" collides with root "a" + keys "b", "c". */
export function markPathCollisions(rows: FlattenedOutputKey[]): void {
  const firstByPath = new Map<string, FlattenedOutputKey>();
  for (const row of rows) {
    const first = firstByPath.get(row.path);
    if (!first) firstByPath.set(row.path, row);
    else if (first.pathId !== row.pathId) {
      first.collision = true;
      row.collision = true;
    }
  }
}

export function flattenJsonSchemaNode(
  rootField: string,
  node: JsonSchemaNode,
  maxDepth = DEFAULT_MAX_SCHEMA_DEPTH,
): FlattenedOutputKey[] {
  const byId = new Map<string, FlattenedOutputKey>();
  const emit = (
    current: JsonSchemaNode, path: string, leafKey: string,
    segments: JsonPathSegment[], optional: boolean, dynamic: boolean,
  ): void => {
    const pathId = JSON.stringify([rootField, ...segments]);
    const existing = byId.get(pathId);
    const refs = collectNodeRefs(current, new Set(), 0, maxDepth);
    if (existing) {
      existing.refs = [...new Set([...existing.refs, ...refs])];
      if (existing.valueKind !== current.kind) existing.valueKind = "union";
      if (current.kind !== "literal" || !Object.is(existing.literalValue, current.value)) {
        delete existing.literalValue;
      }
      if (optional) existing.optional = true;
      return;
    }
    byId.set(pathId, {
      rootField, path, leafKey, segments, pathId, valueKind: current.kind, refs,
      ...(current.kind === "literal" ? { literalValue: current.value } : {}),
      ...(optional ? { optional: true } : {}),
      ...(dynamic ? { dynamic: true } : {}),
    });
  };

  const walk = (
    current: JsonSchemaNode, path: string, leafKey: string, segments: JsonPathSegment[],
    depth: number, optional: boolean, dynamic: boolean,
  ): void => {
    const conditional = optional || Boolean(current.nullable);
    if (depth > maxDepth) {
      emit({ kind: "unknown" }, path, leafKey, segments, true, dynamic);
      return;
    }
    if (current.kind === "object") {
      if (!current.properties.length && segments.length) {
        emit(current, path, leafKey, segments, conditional, dynamic);
      }
      for (const prop of current.properties) {
        // An incomplete pair is retained for the editor, not advertised as an output.
        if (prop.value.kind === "unknown" && prop.value.reason === "odd_argument_count") continue;
        const segment: JsonPathSegment = prop.dynamic
          ? { kind: "dynamic", expr: prop.key }
          : { kind: "key", key: prop.key };
        walk(
          prop.value, path + "." + prop.key, prop.key, [...segments, segment], depth + 1,
          conditional || Boolean(prop.optional || prop.dynamic), dynamic || Boolean(prop.dynamic),
        );
      }
      return;
    }
    if (current.kind === "array") {
      if (!current.items.length && segments.length) {
        emit(current, path, leafKey, segments, conditional, dynamic);
      }
      // Fixed JSON positions and the representative element of an unbounded
      // collection have distinct identities even though both display as [].
      for (const [index, item] of current.items.entries()) {
        const segment: JsonPathSegment = current.homogeneous
          ? { kind: "each" }
          : { kind: "index", index };
        walk(
          item, path + "[]", leafKey + "[]", [...segments, segment], depth + 1,
          conditional || Boolean(current.homogeneous && current.items.length > 1), dynamic,
        );
      }
      return;
    }
    if (current.kind === "union" && current.variants.some(isJsonSchemaValue)) {
      // Keep non-JSON alternatives on the tree. They make every structural path conditional.
      for (const variant of current.variants) {
        if (isJsonSchemaValue(variant)) {
          walk(variant, path, leafKey, segments, depth + 1, conditional || current.variants.length > 1, dynamic);
        }
      }
      return;
    }
    emit(current, path, leafKey, segments, conditional, dynamic);
  };

  walk(node, rootField, rootField, [], 0, false, false);
  const rows = [...byId.values()];
  markPathCollisions(rows);
  return rows;
}
