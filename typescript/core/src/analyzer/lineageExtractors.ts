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

export function collectExprFields(
  expr: Expression | null | undefined,
  out: Set<string>,
  spl?: string,
): void {
  if (!expr) return;
  switch (expr.kind) {
    case "FieldRef":
      if (expr.name && expr.name !== "*") out.add(expr.name);
      break;
    case "Literal":
      if (
        expr.type === "string" &&
        typeof expr.value === "string" &&
        expr.value.trim() &&
        spl &&
        expr.start &&
        spl[expr.start.offset] === "'"
      ) {
        out.add(expr.value);
      }
      break;
    case "Assignment":
      collectExprFields(expr.value, out, spl);
      break;
    case "BinaryOp":
      collectExprFields(expr.left, out, spl);
      collectExprFields(expr.right, out, spl);
      break;
    case "UnaryOp":
      collectExprFields(expr.operand, out, spl);
      break;
    case "FunctionCall":
      for (const a of expr.args) collectExprFields(a, out, spl);
      break;
  }
}

export function formatExpr(expr: Expression | null | undefined, spl?: string): string {
  if (!expr) return "";
  switch (expr.kind) {
    case "FieldRef":
      return expr.name;
    case "Literal":
      if (expr.type === "string" && spl && expr.start && spl[expr.start.offset] === "'") {
        return `'${String(expr.value)}'`;
      }
      return expr.type === "string" ? JSON.stringify(expr.value) : String(expr.value);
    case "UnaryOp":
      return `${expr.operator}${expr.operator === "NOT" ? " " : ""}${formatExpr(expr.operand, spl)}`;
    case "BinaryOp":
      return `${formatExpr(expr.left, spl)} ${expr.operator} ${formatExpr(expr.right, spl)}`;
    case "FunctionCall":
      return `${expr.name}(${expr.args.map((a) => formatExpr(a, spl)).join(", ")})`;
    case "Assignment":
      return `${expr.field_name} = ${formatExpr(expr.value, spl)}`;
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
  let table = posToks[0]?.value ?? null;
  let startIdx = 1;
  while (
    table &&
    startIdx + 1 < posToks.length &&
    posToks[startIdx]!.type === TokenType.DOT &&
    (posToks[startIdx + 1]!.type === TokenType.IDENTIFIER || posToks[startIdx + 1]!.type === TokenType.STRING)
  ) {
    table = `${table}.${posToks[startIdx + 1]!.value}`;
    startIdx += 2;
  }
  const keys: Array<{ lookupCol: string; eventField: string }> = [];
  const outputs: Array<{ lookupCol: string; destField: string }> = [];
  let inOutput = false;
  for (let i = startIdx; i < posToks.length; i++) {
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

export function parseTstatsClause(spl: string, cmd: Command): {
  outputs: Array<{ fn: string; field: string | null; alias: string }>;
  byFields: string[];
} {
  const slice = spl.slice(cmd.start.offset, Math.min(spl.length, cmd.end.offset + 1));
  const toks = new Lexer(slice).tokenize().filter((t) => t.type !== TokenType.EOF && t.type !== TokenType.COMMA);
  const outputs: Array<{ fn: string; field: string | null; alias: string }> = [];
  const byFields: string[] = [];
  let section: "aggs" | "where" | "by" = "aggs";

  for (let i = 1; i < toks.length; i++) {
    const t = toks[i]!;
    const u = t.value.toUpperCase();
    if (section === "aggs" && (u === "WHERE" || u === "FROM" || u === "GROUPBY")) {
      section = u === "GROUPBY" ? "by" : "where";
      continue;
    }
    if (u === "BY" || u === "GROUPBY") {
      section = "by";
      continue;
    }
    if (section === "aggs") {
      if (t.type === TokenType.IDENTIFIER && toks[i + 1]?.type === TokenType.EQ) {
        i += 2;
        continue;
      }
      if (t.type === TokenType.IDENTIFIER) {
        const fn = t.value;
        let field: string | null = null;
        if (toks[i + 1]?.type === TokenType.LPAREN) {
          let depth = 1;
          const inner: string[] = [];
          let j = i + 2;
          while (j < toks.length && depth > 0) {
            if (toks[j]!.type === TokenType.LPAREN) depth += 1;
            else if (toks[j]!.type === TokenType.RPAREN) depth -= 1;
            if (depth > 0) inner.push(toks[j]!.value);
            j += 1;
          }
          field = inner.join("") || null;
          i = j - 1;
        }
        let alias = field ? `${fn}(${field})` : fn;
        if (toks[i + 1] && (toks[i + 1]!.type === TokenType.AS || toks[i + 1]!.value.toUpperCase() === "AS") && toks[i + 2]) {
          alias = toks[i + 2]!.value;
          i += 2;
        }
        outputs.push({ fn, field, alias });
      }
    } else if (section === "by") {
      if (t.type === TokenType.IDENTIFIER && toks[i + 1]?.type === TokenType.EQ) {
        i += 2;
        continue;
      }
      if (t.type === TokenType.IDENTIFIER || t.type === TokenType.STRING) {
        if (!byFields.includes(t.value)) byFields.push(t.value);
      }
    }
  }
  return { outputs, byFields };
}

export function extractJoinKeys(cmd: Command): string[] {
  const keys: string[] = [];
  for (const arg of cmd.args) {
    if (typeof arg.value === "string") {
      const v = arg.value.trim();
      if (v && !v.includes("=") && !v.startsWith("[")) keys.push(v);
    }
  }
  return keys;
}
