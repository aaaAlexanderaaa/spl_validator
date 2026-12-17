// Role: Fold a bounded, side-effect-free subset of Classic SPL macro validation using the core expression AST.
import { decodeQuoted, readDelimited } from "../fidelity.js";
import { Lexer } from "../lexer.js";
import { ExpressionParser } from "../parser/expressionParser.js";
import type { Expression } from "../parser/expressionTypes.js";
import { TokenType } from "../tokens.js";
import type { BoundArgument } from "./scanner.js";

type Scalar = string | number | boolean | null;
// undefined means "not statically known"; it must never behave like SPL null.
type Value = Scalar | undefined;

export type ValidationCheck =
  | { status: "failed"; message?: string }
  | { status: "passed" | "partial" };

function numeric(value: number): number | undefined {
  return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? value : undefined;
}

function argumentLiteral(raw: string): Value {
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) return numeric(Number(raw));
  if (/^true(?:\(\))?$/i.test(raw)) return true;
  if (/^false(?:\(\))?$/i.test(raw)) return false;
  if (/^null(?:\(\))?$/i.test(raw)) return null;
  if (raw.startsWith('"')) {
    const token = readDelimited(raw, 0);
    if (token.closed && token.end === raw.length) return decodeQuoted(raw.slice(1, -1), '"');
  }
  return undefined;
}

function binary(op: string, a: Value, b: Value): Value {
  if (a == null || b == null || typeof a !== typeof b) return undefined;
  if (op === "=" || op === "==") return a === b;
  if (op === "!=" || op === "<>") return a !== b;
  if (typeof a === "number" && typeof b === "number") {
    switch (op) {
      case ">": return a > b;
      case ">=": return a >= b;
      case "<": return a < b;
      case "<=": return a <= b;
      case "+": return numeric(a + b);
      case "-": return numeric(a - b);
      case "*": return numeric(a * b);
      case "/": return b === 0 ? undefined : numeric(a / b);
    }
  }
  if (typeof a === "boolean" && typeof b === "boolean") {
    if (op === "AND") return a && b;
    if (op === "OR") return a || b;
    if (op === "XOR") return a !== b;
  }
  return undefined;
}

function fold(expr: Expression, args: ReadonlyMap<string, Value>): Value {
  switch (expr.kind) {
    case "Literal": {
      const v = expr.value;
      if (typeof v === "number") return numeric(v);
      if (v === null || typeof v === "boolean" || typeof v === "string") return v;
      return undefined;
    }
    case "FieldRef":
      return args.get(expr.name.replace(/^\$(\w+)\$$/, "$1"));
    case "UnaryOp": {
      const v = fold(expr.operand, args);
      if (typeof v === "boolean" && expr.operator === "NOT") return !v;
      if (typeof v === "number" && expr.operator === "-") return -v;
      return undefined;
    }
    case "BinaryOp":
      return binary(expr.operator, fold(expr.left, args), fold(expr.right, args));
    case "FunctionCall": {
      const name = expr.name.toLowerCase();
      const count = expr.args.length;
      const at = (i: number) => fold(expr.args[i]!, args);
      if (count === 0 && name === "null") return null;
      if (count === 0 && (name === "true" || name === "false")) return name === "true";
      if (count === 3 && name === "if") {
        const condition = at(0);
        return typeof condition === "boolean" ? at(condition ? 1 : 2) : undefined;
      }
      if (count > 0 && count % 2 === 0 && name === "validate") {
        for (let i = 0; i < count; i += 2) {
          const condition = at(i);
          if (typeof condition !== "boolean") return undefined;
          if (!condition) return at(i + 1);
        }
        return null;
      }
      if (count === 1 && (name === "isnull" || name === "isnotnull")) {
        const v = at(0);
        if (v !== undefined) return name === "isnull" ? v === null : v !== null;
      }
      return undefined;
    }
    default: return undefined;
  }
}

export function checkValidation(expression: string, bindings: ReadonlyMap<string, BoundArgument>): ValidationCheck {
  const partial: ValidationCheck = { status: "partial" };
  if (!expression.trim() || expression.length > 8192) return partial;
  const tokens = new Lexer(expression).tokenize();
  if (tokens.length > 256 || tokens.some((t) =>
    t.type === TokenType.ERROR || t.type === TokenType.MACRO ||
    (t.type === TokenType.NUMBER && numeric(Number(t.value)) === undefined) ||
    (t.type === TokenType.STRING && t.value.includes("$")),
  )) return partial;

  const environment = new Map<string, Value>();
  for (const [name, binding] of bindings) environment.set(name, argumentLiteral(binding.value));
  const parser = new ExpressionParser(tokens);
  let expr: Expression;
  try {
    expr = parser.parseExpression();
  } catch {
    // A syntax outside this restricted interpreter is not proof that the macro is invalid.
    return partial;
  }
  if (!parser.atEnd()) return partial;
  const result = fold(expr, environment);
  if (result === true || result === null) return { status: "passed" };
  if (result === false) return { status: "failed" };
  if (typeof result === "string") return { status: "failed", message: result };
  return partial;
}
