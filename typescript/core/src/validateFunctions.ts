import type { Pipeline } from "./ast.js";
import type { Expression, FunctionCall } from "./parser/expressionTypes.js";
import { addError } from "./models/result.js";
import type { ValidationResult } from "./models/result.js";
import { DEFAULT_REGISTRY } from "./registry.js";
import type { Registry } from "./registry.js";

function findFunctionCalls(expr: Expression | null | undefined): FunctionCall[] {
  if (!expr) return [];
  switch (expr.kind) {
    case "FunctionCall": {
      return [expr];
    }
    case "Assignment":
      return findFunctionCalls(expr.value);
    case "BinaryOp":
      return [...findFunctionCalls(expr.left), ...findFunctionCalls(expr.right)];
    case "UnaryOp":
      return findFunctionCalls(expr.operand);
    default:
      return [];
  }
}

function validateSingleFunction(
  funcCall: FunctionCall,
  context: string,
  result: ValidationResult,
  registry: Registry,
): void {
  if (!registry.isKnownFunction(funcCall.name)) {
    addError(
      result,
      "SPL023",
      `Unknown function '${funcCall.name}'`,
      funcCall.start,
      funcCall.end,
    );
  } else {
    const arityErr = registry.validateFunctionArity(funcCall.name, funcCall.args.length, context);
    if (arityErr) {
      addError(result, "SPL020", arityErr, funcCall.start, funcCall.end);
    }
    const ctxErr = registry.validateFunctionContext(funcCall.name, context);
    if (ctxErr) {
      addError(result, "SPL021", ctxErr, funcCall.start, funcCall.end);
    }
  }
  for (const arg of funcCall.args) {
    if (arg.kind === "FunctionCall") {
      validateSingleFunction(arg, context, result, registry);
    }
  }
}

export function validateFunctions(
  pipeline: Pipeline,
  result: ValidationResult,
  registry: Registry = DEFAULT_REGISTRY,
): void {
  for (const cmd of pipeline.commands) {
    const cmdName = registry.canonicalCommandName(cmd.name);
    let context = "eval";
    if (["stats", "chart", "timechart", "eventstats", "streamstats", "top", "rare", "sistats", "sichart", "sitimechart", "sitop", "sirare", "mstats", "tstats", "geostats"].includes(cmdName)) {
      context = "stats";
    }

    for (const arg of cmd.args) {
      const expr = arg.value;
      if (!expr || typeof expr !== "object" || !("kind" in expr)) continue;
      for (const fc of findFunctionCalls(expr as Expression)) {
        validateSingleFunction(fc, context, result, registry);
      }
    }
  }
}
