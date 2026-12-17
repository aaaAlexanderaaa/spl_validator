// Role: Check each expression with its call-local registry, grammar context and provable return constraints.
import type { Pipeline } from "./ast.js";
import type { Expression, FunctionCall } from "./parser/expressionTypes.js";
import { addError, addWarning, type ValidationResult } from "./models/result.js";
import { DEFAULT_REGISTRY, type Registry } from "./registry.js";

type ValueKind = "boolean" | "scalar" | "array" | "object" | "unknown";

function valueKind(expr: Expression): ValueKind {
  switch (expr.kind) {
    case "Literal":
      if (expr.type === "array" || expr.type === "boolean") return expr.type;
      return expr.type === "string" || expr.type === "number" ? "scalar" : "unknown";
    case "UnaryOp": return expr.operator === "NOT" ? "boolean" : "scalar";
    case "BinaryOp": return ["+", "-", ".", "*", "/", "%"].includes(expr.operator) ? "scalar" : "boolean";
    case "FunctionCall":
      switch (expr.name.toLowerCase()) {
        case "true": case "false": case "like": case "match": case "in": case "cidrmatch":
        case "isbool": case "isint": case "isnull": case "isnotnull": case "isnum": case "isstr":
        case "searchmatch": case "json_has_key": case "json_has_key_exact": case "json_valid":
          return "boolean";
        case "json_array": case "mv_to_json_array": return "array";
        case "json_object": return "object";
        case "lower": case "upper": case "len": case "tostring": case "tonumber":
        case "now": case "random": case "round": case "abs": return "scalar";
        default: return "unknown";
      }
    default: return "unknown";
  }
}

function* walk(root: Expression): Generator<Expression> {
  const nodes = [root];
  while (nodes.length) {
    const node = nodes.pop()!;
    yield node;
    if (node.kind === "Assignment") nodes.push(node.value);
    if (node.kind === "BinaryOp") nodes.push(node.right, node.left);
    if (node.kind === "UnaryOp") nodes.push(node.operand);
    if (node.kind === "FunctionCall") {
      for (let i = node.args.length - 1; i >= 0; i--) nodes.push(node.args[i]!);
    }
  }
}

function definitelyNotArray(value: Expression): boolean {
  if (value.kind === "Literal" && value.type === "string") {
    try { return !Array.isArray(JSON.parse(String(value.value))); }
    catch { return true; }
  }
  const kind = valueKind(value);
  return kind !== "unknown" && kind !== "array";
}

function checkFunction(
  call: FunctionCall, context: string, result: ValidationResult, registry: Registry,
): void {
  const { name, args, start, end } = call;
  const key = name.toLowerCase();
  const count = args.length;
  const params = { key: name, count, context };
  if (!registry.isKnownFunction(name)) {
    addError(result, "SPL023", "Unknown function '" + name + "'", start, end, undefined,
      { reasonId: "function.unknown", params });
    return;
  }
  const contextError = registry.validateFunctionContext(name, context);
  if (contextError) {
    addError(result, "SPL021", contextError, start, end, undefined, { reasonId: "function.context", params });
    return;
  }
  const arityError = registry.validateFunctionArity(name, count, context);
  if (arityError) {
    const spec = registry.getFunction(name, context);
    const offset = spec?.pair_offset;
    const pairs = offset !== undefined && (count - offset) % 2 !== 0;
    addError(result, "SPL020", arityError, start, end, undefined, {
      reasonId: pairs ? "function.pairs" : "function.arity",
      params: { ...params, minimum: spec?.min_args, maximum: spec?.max_args ?? undefined },
    });
    return;
  }
  if (key === "mvfilter" && args.length) {
    const fields = new Set<string>();
    for (const node of walk(args[0]!)) if (node.kind === "FieldRef") fields.add(node.name);
    if (fields.size > 1) {
      addError(result, "SPL020", "mvfilter may reference only one distinct field", start, end, undefined,
        { reasonId: "function.mvfilter", params: { ...params, fields: Array.from(fields) } });
    }
  }
  if (key === "json_extend") {
    for (let i = 2; i < count; i += 2) {
      const value = args[i]!;
      if (definitelyNotArray(value)) {
        addError(result, "SPL020", "json_extend requires an array for each added value",
          value.start, value.end, undefined, { reasonId: "function.array", params: { ...params, argument: i + 1 } });
      }
    }
  }
  if (key === "json_set_exact" && count > 3) {
    addWarning(result, "SPL055",
      "The json_set_exact documentation disagrees about object versus array output for multiple pairs.",
      start, end, undefined, { reasonId: "json.exactConflict", params });
  }
}

function validateExpression(
  expr: Expression, command: string, result: ValidationResult, registry: Registry, context = "eval",
): void {
  if (command === "eval" && expr.kind === "Assignment" && valueKind(expr.value) === "boolean") {
    const rhs = expr.value;
    addError(result, "SPL021", "Classic eval cannot assign a Boolean result directly to a field",
      rhs.start, rhs.end, "Use the Boolean expression as an if or case condition.",
      { reasonId: "expression.booleanAssignment", params: { command, field: expr.field_name } });
  }
  if (command === "where" && ["scalar", "object", "array"].includes(valueKind(expr))) {
    addError(result, "SPL021", "where requires a Boolean predicate", expr.start, expr.end,
      undefined, { reasonId: "expression.predicate", params: { command } });
  }
  for (const node of walk(expr)) {
    if (node.kind === "FunctionCall") checkFunction(node, node === expr ? context : "eval", result, registry);
  }
}

export function validateFunctions(
  pipeline: Pipeline, result: ValidationResult, registry: Registry = DEFAULT_REGISTRY,
): void {
  for (const cmd of pipeline.commands) {
    const name = registry.canonicalCommandName(cmd.name);
    for (const { value } of cmd.args) {
      if (!value || typeof value !== "object" || !("kind" in value)) continue;
      validateExpression(value as Expression, name, result, registry);
    }
    // The outer aggregate signature is checked by CommandParser.parseStatsArgs.
    // Its eval(...) body is an expression, not another statistics context.
    for (const agg of cmd.aggregations) {
      if (name === "tstats") continue; // PREFIX is a field designator; other nested calls were rejected.
      for (const expr of agg.args) {
        const context = agg.function.toLowerCase() === "sparkline" && !agg.wrappedEval ? "stats" : "eval";
        validateExpression(expr, name, result, registry, context);
      }
    }
  }
}
