// Role: Clause and expression field extractors supporting pipeline field-lineage tracking.
import type { Command } from "../ast.js";
import type { Expression } from "../parser/expressionTypes.js";
import { Lexer } from "../lexer.js";
import { TokenType } from "../tokens.js";
import type { Registry } from "../registry.js";
import type { StageCategory } from "./lineageTypes.js";

export const DEFAULT_EVENT_FIELDS = ["_time", "_raw", "host", "source", "sourcetype", "index"];
export const ORCHESTRATING_CMDS = new Set([
  "append",
  "appendcols",
  "appendpipe",
  "join",
  "union",
  "multisearch",
  "map",
  "foreach",
  "localop",
  "redistribute",
]);
export const TRANSFORMING_DROP_CMDS = new Set([
  "stats",
  "chart",
  "timechart",
  "top",
  "rare",
  "sistats",
  "sichart",
  "sitimechart",
  "geostats",
  "tstats",
  "mstats",
  "contingency",
]);

export function collectExprFields(expr: Expression | null | undefined, out: Set<string>): void {
  if (!expr) return;
  switch (expr.kind) {
    case "FieldRef":
      if (expr.name && expr.name !== "*") out.add(expr.name);
      break;
    case "Assignment":
      collectExprFields(expr.value, out);
      break;
    case "BinaryOp":
      collectExprFields(expr.left, out);
      collectExprFields(expr.right, out);
      break;
    case "UnaryOp":
      collectExprFields(expr.operand, out);
      break;
    case "FunctionCall":
      for (const a of expr.args) collectExprFields(a, out);
      break;
  }
}

export function formatExpr(expr: Expression | null | undefined): string {
  if (!expr) return "";
  switch (expr.kind) {
    case "FieldRef":
      return expr.name;
    case "Literal":
      return expr.type === "string" ? JSON.stringify(expr.value) : String(expr.value);
    case "UnaryOp":
      return `${expr.operator}${expr.operator === "NOT" ? " " : ""}${formatExpr(expr.operand)}`;
    case "BinaryOp":
      return `${formatExpr(expr.left)} ${expr.operator} ${formatExpr(expr.right)}`;
    case "FunctionCall":
      return `${expr.name}(${expr.args.map(formatExpr).join(", ")})`;
    case "Assignment":
      return `${expr.field_name} = ${formatExpr(expr.value)}`;
  }
}

export function commandSlice(spl: string, cmd: Command): string {
  const raw = spl.slice(cmd.start.offset, Math.min(spl.length, cmd.end.offset + 1)).trim();
  return raw.length > 96 ? `${raw.slice(0, 93)}...` : raw || cmd.name;
}

export function classifyStage(canonical: string, registry: Registry): StageCategory {
  if (ORCHESTRATING_CMDS.has(canonical)) return "orchestrating";
  const def = registry.getCommand(canonical);
  if (def?.type === "generating") return "generating";
  if (def?.type === "transforming" || TRANSFORMING_DROP_CMDS.has(canonical)) return "transforming";
  return "streaming";
}

export function parseRenamePairs(spl: string, cmd: Command): Array<[string, string]> {
  const slice = spl.slice(cmd.start.offset, Math.min(spl.length, cmd.end.offset + 1));
  const toks = new Lexer(slice)
    .tokenize()
    .filter((t) => t.type !== TokenType.EOF && t.type !== TokenType.COMMA);
  const pairs: Array<[string, string]> = [];
  for (let i = 1; i + 2 < toks.length; i++) {
    if (toks[i + 1]!.type === TokenType.AS) {
      pairs.push([toks[i]!.value, toks[i + 2]!.value]);
      i += 2;
    }
  }
  return pairs;
}

export function parseLookupClause(spl: string, cmd: Command): {
  table: string | null;
  keys: Array<{ lookupCol: string; eventField: string }>;
  outputs: Array<{ lookupCol: string; destField: string }>;
} {
  const slice = spl.slice(cmd.start.offset, Math.min(spl.length, cmd.end.offset + 1));
  const toks = new Lexer(slice)
    .tokenize()
    .filter((t) => t.type !== TokenType.EOF && t.type !== TokenType.COMMA);
  const posToks: Array<{ type: TokenType; value: string }> = [];
  for (let i = 1; i < toks.length; i++) {
    if (toks[i]!.type === TokenType.IDENTIFIER && toks[i + 1]?.type === TokenType.EQ) {
      i += 2;
      continue;
    }
    posToks.push({ type: toks[i]!.type, value: toks[i]!.value });
  }
  const table = posToks[0]?.value ?? null;
  const keys: Array<{ lookupCol: string; eventField: string }> = [];
  const outputs: Array<{ lookupCol: string; destField: string }> = [];
  let inOutput = false;
  for (let i = 1; i < posToks.length; i++) {
    const t = posToks[i]!;
    const u = t.value.toUpperCase();
    if (t.type === TokenType.OUTPUT || t.type === TokenType.OUTPUTNEW || u === "OUTPUT" || u === "OUTPUTNEW") {
      inOutput = true;
      continue;
    }
    if (t.type !== TokenType.IDENTIFIER && t.type !== TokenType.STRING) continue;
    let alias = t.value;
    if (posToks[i + 1] && (posToks[i + 1]!.type === TokenType.AS || posToks[i + 1]!.value.toUpperCase() === "AS")) {
      if (posToks[i + 2]) {
        alias = posToks[i + 2]!.value;
        i += 2;
      }
    }
    if (inOutput) outputs.push({ lookupCol: t.value, destField: alias });
    else keys.push({ lookupCol: t.value, eventField: alias });
  }
  return { table, keys, outputs };
}

export function extractRexCaptures(spl: string, cmd: Command): {
  sourceField: string;
  captures: string[];
  isSed: boolean;
} {
  const sourceField = typeof cmd.options["field"] === "string" ? String(cmd.options["field"]) : "_raw";
  const isSed = String(cmd.options["mode"] ?? "").toLowerCase() === "sed";
  const slice = spl.slice(cmd.start.offset, Math.min(spl.length, cmd.end.offset + 1));
  const captures: string[] = [];
  const re = /\(\?<([A-Za-z_][A-Za-z0-9_.]*)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(slice)) !== null) {
    if (!captures.includes(m[1]!)) captures.push(m[1]!);
  }
  return { sourceField, captures, isSed };
}

export function parseFieldProjection(spl: string, cmd: Command): { isExclude: boolean; listed: string[] } {
  const slice = spl.slice(cmd.start.offset, Math.min(spl.length, cmd.end.offset + 1));
  const toks = new Lexer(slice).tokenize().filter((t) => t.type !== TokenType.EOF && t.type !== TokenType.COMMA);
  let isExclude = false;
  const listed: string[] = [];
  for (let t = 1; t < toks.length; t++) {
    const tok = toks[t]!;
    if (tok.type === TokenType.MINUS) {
      isExclude = true;
      continue;
    }
    if (tok.type === TokenType.PLUS) {
      isExclude = false;
      continue;
    }
    if (tok.type === TokenType.STAR) listed.push("*");
    else if (tok.type === TokenType.IDENTIFIER || tok.type === TokenType.STRING) listed.push(tok.value);
  }
  return { isExclude, listed };
}
