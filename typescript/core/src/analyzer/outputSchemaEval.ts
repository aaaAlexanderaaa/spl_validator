// Role: Evaluate JSON-shaped SPL1 expressions against the exact values read by one assignment.
import type { Expression, FunctionCall } from "../parser/expressionTypes.js";
import { collectExprFields, formatExpr } from "./lineageExtractors.js";
import { isJsonSchemaValue } from "./outputSchemaTypes.js";
import type { JsonObjectProperty, JsonSchemaNode } from "./outputSchemaTypes.js";
import { checkBudget, cloneJsonSchemaNode, createBudget, mergeJsonNodes, partial } from "./outputSchemaMerge.js";
import type { NodeBudget, PathArgSpec } from "./outputSchemaMerge.js";
import { changeJsonPath, readJsonPath } from "./outputSchemaOps.js";

export interface EvalContext {
  spl: string;
  maxDepth: number;
  maxNodes: number;
  stageIndex: number;
  bindings: Map<string, JsonSchemaNode>;
  origins: Map<string, string[]>;
  constants: Map<string, unknown>;
}

function isSingleQuoted(expr: Expression, spl: string): boolean {
  return (expr.kind === "FieldRef" || (expr.kind === "Literal" && expr.type === "string")) &&
    spl[expr.start.offset] === "'";
}

function fieldName(expr: Expression, spl: string): string | undefined {
  if (expr.kind === "FieldRef") return expr.name;
  if (expr.kind === "Literal" && isSingleQuoted(expr, spl)) return String(expr.value);
  return undefined;
}

function pathSpec(expr: Expression, ctx: EvalContext): PathArgSpec {
  const { spl, constants } = ctx;
  const field = fieldName(expr, spl);
  const resolved = field === undefined ? undefined : constants.get(field);
  if (typeof resolved === "string" || typeof resolved === "number") {
    return { key: String(resolved), dynamic: false };
  }
  if (isSingleQuoted(expr, spl)) {
    return { key: "'" + fieldName(expr, spl) + "'", dynamic: true };
  }
  if (expr.kind === "Literal" && ["string", "number", "boolean"].includes(expr.type)) {
    return { key: String(expr.value), dynamic: false };
  }
  return { key: formatExpr(expr, spl) || "<dynamic>", dynamic: true };
}

function makeExprNode(expr: Expression, spl: string): JsonSchemaNode {
  const refs = new Set<string>();
  collectExprFields(expr, refs, spl);
  return { kind: "expr", expr: formatExpr(expr, spl), refs: [...refs] };
}

function nullValue(): JsonSchemaNode {
  return { kind: "literal", valueType: "null", value: null };
}

export function jsonLiteralToNode(
  value: unknown,
  stageIndex: number,
  budget: NodeBudget,
  depth: number,
  maxDepth: number,
): JsonSchemaNode {
  const limit = checkBudget(budget, depth, maxDepth);
  if (limit) return limit;
  if (value === null) return nullValue();
  const valueType = typeof value;
  if (valueType === "string" || valueType === "number" || valueType === "boolean") {
    return { kind: "literal", valueType, value };
  }
  const convert = (v: unknown) => jsonLiteralToNode(v, stageIndex, budget, depth + 1, maxDepth);
  if (Array.isArray(value)) {
    const items: JsonSchemaNode[] = [];
    for (const element of value) {
      items.push(convert(element));
      if (budget.remaining <= 0 && items.length < value.length) {
        return partial({ kind: "array", items, stageIndex }, "node_budget_exceeded");
      }
    }
    return { kind: "array", items, stageIndex };
  }
  if (typeof value === "object") {
    const properties: JsonObjectProperty[] = [];
    const entries = Object.entries(value);
    for (const [key, v] of entries) {
      properties.push({ key, value: convert(v), stageIndex });
      if (budget.remaining <= 0 && properties.length < entries.length) {
        return partial({ kind: "object", properties, stageIndex }, "node_budget_exceeded");
      }
    }
    return { kind: "object", properties, stageIndex };
  }
  return { kind: "unknown", reason: "unknown_literal" };
}

/** Only fold unambiguous boolean constants; never run SPL expressions. */
function truth(expr: Expression, spl: string): boolean | undefined {
  if (expr.kind === "FunctionCall" && !expr.args.length) {
    if (expr.name.toLowerCase() === "true") return true;
    if (expr.name.toLowerCase() === "false") return false;
  }
  if (expr.kind === "Literal" && expr.type === "boolean") return Boolean(expr.value);
  if (expr.kind !== "BinaryOp" || expr.left.kind !== "Literal" || expr.right.kind !== "Literal") return undefined;
  if (isSingleQuoted(expr.left, spl) || isSingleQuoted(expr.right, spl)) return undefined;
  if (expr.left.type !== expr.right.type || !["number", "boolean"].includes(expr.left.type)) return undefined;
  const same = expr.left.value === expr.right.value;
  if (expr.operator === "=" || expr.operator === "==") return same;
  if (expr.operator === "!=") return !same;
  return undefined;
}

function definiteNonNull(node: JsonSchemaNode): boolean {
  if (node.nullable || node.partialReasons?.length) return false;
  if (node.kind === "union") return node.variants.length > 0 && node.variants.every(definiteNonNull);
  if (node.kind === "literal") return node.valueType !== "null";
  return node.kind === "object" || node.kind === "array";
}

function conditions(
  call: FunctionCall,
  ctx: EvalContext,
  depth: number,
  evaluate: (arg: Expression) => JsonSchemaNode,
): JsonSchemaNode {
  const { args } = call;
  const fn = call.name.toLowerCase();
  const choices: JsonSchemaNode[] = [];
  let nullable = false;
  if (fn === "if") {
    if (args.length !== 3) return makeExprNode(call, ctx.spl);
    const condition = truth(args[0]!, ctx.spl);
    if (condition !== undefined) return evaluate(args[condition ? 1 : 2]!);
    choices.push(evaluate(args[1]!), evaluate(args[2]!));
  } else if (fn === "case") {
    nullable = true;
    for (let i = 0; i + 1 < args.length; i += 2) {
      const condition = truth(args[i]!, ctx.spl);
      if (condition === false) continue;
      choices.push(evaluate(args[i + 1]!));
      if (condition === true) {
        nullable = false;
        break;
      }
    }
  } else {
    // coalesce considers a later alternative only if all earlier ones might be NULL.
    nullable = true;
    for (const arg of args) {
      const value = evaluate(arg);
      const candidates = value.kind === "union" ? value.variants : [value];
      for (const option of candidates) {
        if (option.kind === "literal" && option.valueType === "null") continue;
        choices.push(option.nullable ? { ...option, nullable: false } : option);
      }
      if (definiteNonNull(value)) {
        nullable = false;
        break;
      }
    }
  }
  if (!choices.length) return nullValue();
  if (!choices.some(isJsonSchemaValue)) return makeExprNode(call, ctx.spl);
  const combined = mergeJsonNodes(choices, createBudget(ctx.maxNodes), depth, ctx.maxDepth, ctx.stageIndex);
  return nullable ? { ...combined, nullable: true } : combined;
}

export function evalSchemaExpression(
  expr: Expression,
  ctx: EvalContext,
  budget: NodeBudget,
  depth = 0,
): JsonSchemaNode {
  const { spl, stageIndex, maxDepth } = ctx;
  const field = fieldName(expr, spl);
  if (field !== undefined) {
    const bound = ctx.bindings.get(field);
    if (bound) return cloneJsonSchemaNode(bound, budget, depth, maxDepth, field);
    const limit = checkBudget(budget, depth, maxDepth);
    if (limit) return limit;
    const roots = ctx.origins.get(field);
    return { kind: "field", field, ...(roots?.length ? { originFields: roots } : {}) };
  }
  if (expr.kind === "Literal") {
    if (expr.type === "macro") return { kind: "unknown", reason: "unexpanded_macro" };
    if (["string", "number", "boolean", "null", "object", "array"].includes(expr.type)) {
      return jsonLiteralToNode(expr.value, stageIndex, budget, depth, maxDepth);
    }
    return { kind: "unknown", reason: "literal:" + expr.type };
  }
  const limit = checkBudget(budget, depth, maxDepth);
  if (limit) return limit;
  if (expr.kind === "Assignment") return evalSchemaExpression(expr.value, ctx, budget, depth + 1);
  if (expr.kind === "UnaryOp" && expr.operator === "-" &&
      expr.operand.kind === "Literal" && expr.operand.type === "number") {
    return { kind: "literal", valueType: "number", value: -Number(expr.operand.value) };
  }
  if (expr.kind !== "FunctionCall") return makeExprNode(expr, spl);
  const fn = expr.name.toLowerCase();
  const { args } = expr;
  const evaluate = (arg: Expression) => evalSchemaExpression(arg, ctx, budget, depth + 1);
  if (fn === "true" || fn === "false") return { kind: "literal", valueType: "boolean", value: fn === "true" };
  if (fn === "null") return nullValue();
  if (fn === "if" || fn === "case" || fn === "coalesce") return conditions(expr, ctx, depth, evaluate);
  if (fn === "json_object") {
    const props = new Map<string, JsonObjectProperty>();
    const reasons: string[] = [];
    let hasDynamicKeys = false;
    for (let i = 0; i < args.length; i += 2) {
      const keyArg = args[i]!;
      const valueArg = args[i + 1];
      const { key, dynamic } = pathSpec(keyArg, ctx);
      if (!valueArg) {
        reasons.push("odd_argument_count");
        if (i === 0) break;
      }
      if (dynamic) hasDynamicKeys = true;
      const id = (dynamic ? "D:" : "S:") + key;
      if (!valueArg && props.has(id)) break;
      props.set(id, {
        key, ...(dynamic ? { dynamic: true } : {}), ...(!valueArg ? { optional: true } : {}),
        value: valueArg ? evaluate(valueArg) : { kind: "unknown", reason: "odd_argument_count" },
        stageIndex, start: keyArg.start, end: (valueArg ?? keyArg).end,
      });
      if (budget.remaining <= 0 && i + 2 < args.length) {
        reasons.push("node_budget_exceeded");
        break;
      }
    }
    return partial({
      kind: "object", properties: [...props.values()], ...(hasDynamicKeys ? { hasDynamicKeys: true } : {}), stageIndex,
    }, ...reasons);
  }
  if (fn === "json_array") {
    const items: JsonSchemaNode[] = [];
    for (const arg of args) {
      items.push(evaluate(arg));
      if (budget.remaining <= 0 && items.length < args.length) {
        return partial({ kind: "array", items, stageIndex }, "node_budget_exceeded");
      }
    }
    return { kind: "array", items, stageIndex };
  }
  const first = args[0];
  if (!first) return makeExprNode(expr, spl);
  if (fn === "mv_to_json_array") {
    const item = evaluate(first);
    if (item.kind === "array" && item.multivalue) return { ...item, multivalue: false, stageIndex };
    return { kind: "array", items: [item], homogeneous: true, stageIndex };
  }
  if (!(fn === "json" || fn.startsWith("json_") || fn === "spath")) return makeExprNode(expr, spl);

  let current = evaluate(first);
  const known = current.kind === "field" ? ctx.constants.get(current.field) :
    current.kind === "literal" ? current.value : undefined;
  if (typeof known === "string") {
    try {
      current = jsonLiteralToNode(JSON.parse(known), stageIndex, budget, depth, maxDepth);
    } catch {
      return nullValue();
    }
  }
  if (fn === "json") return current;
  if (fn === "json_array_to_mv") {
    if (current.kind !== "array") return makeExprNode(expr, spl);
    return { ...current, multivalue: true, stageIndex };
  }
  const pathCtx = { stageIndex, budget, maxDepth };
  if (fn === "json_extract" || fn === "json_extract_exact" || fn === "spath") {
    if (args.length === 1) return current;
    const items = args.slice(1).map((arg) => readJsonPath(current, pathSpec(arg, ctx), fn === "json_extract_exact", pathCtx));
    return items.length === 1 ? items[0]! : { kind: "array", items, stageIndex };
  }
  if (fn === "json_delete") {
    for (const key of args.slice(1)) {
      const spec = pathSpec(key, ctx);
      const paths: PathArgSpec[] = [];
      const field = fieldName(key, spl);
      const group = field !== undefined ? ctx.constants.get(field) : key.kind === "Literal" ? key.value : undefined;
      if (Array.isArray(group)) {
        for (const item of group) paths.push({ key: String(item), dynamic: typeof item !== "string" });
      } else if (key.kind === "FunctionCall" && key.name.toLowerCase() === "json_array") {
        for (const item of key.args) paths.push(pathSpec(item, ctx));
      } else paths.push(spec);
      for (const path of paths) current = changeJsonPath(current, path, false, { mode: "delete" }, {}, pathCtx);
    }
    return current;
  }
  if (["json_set", "json_set_exact", "json_append", "json_extend"].includes(fn)) {
    const exact = fn === "json_set_exact";
    const mode = fn === "json_append" ? "append" : fn === "json_extend" ? "extend" : "set";
    for (let i = 1; i + 1 < args.length; i += 2) {
      const key = args[i]!;
      const value = args[i + 1]!;
      const span = { start: key.start, end: value.end };
      current = changeJsonPath(current, pathSpec(key, ctx), exact, { mode, value: evaluate(value) }, span, pathCtx);
    }
    if (args.length % 2 === 0) current = partial(current, "incomplete_json_pair");
    if (exact && args.length >= 5) {
      // The 10.4 overview and Usage disagree. The object is only a candidate.
      const reason = "json_set_exact_multi_pair_doc_conflict";
      return { kind: "union", variants: [current, { kind: "unknown", reason }], partialReasons: [reason] };
    }
    return current;
  }
  return makeExprNode(expr, spl);
}
