// Role: Bind aggregate slots, options and grouping clauses without consuming tstats WHERE as fields.
import type { Aggregation, Clause } from "../ast.js";
import { addError, type ValidationResult } from "../models/result.js";
import { CommandParser } from "../parser/commandParser.js";
import { type Token, TokenType as T } from "../tokens.js";
import type { ParsedCommandBody } from "./commandHandlers.js";

type Span = Pick<Token, "start" | "end">;

function report(
  result: ValidationResult, span: Span, command: string, reasonId: string, message: string, field?: string,
): void {
  addError(result, "SPL011", message, span.start, span.end, undefined,
    { reasonId, params: { command, field } });
}

function validateTstats(agg: Aggregation, result: ValidationResult): void {
  if (agg.wrappedEval || agg.args.some(a => a.kind === "FunctionCall" && a.name.toLowerCase() !== "prefix")) {
    report(result, agg, "tstats", "tstats.nested", "tstats does not support nested eval expressions");
  }
  for (const a of agg.args) {
    if (a.kind === "FieldRef" && a.name.includes("*")) {
      report(result, a, "tstats", "stats.wildcard", "tstats aggregation fields cannot contain wildcards", a.name);
    }
  }
}

function groupHead(c: CommandParser): boolean {
  if (!c.match(T.BY, T.OVER) && !(c.match(T.IDENTIFIER) && c.current().value.toLowerCase() === "groupby")) return false;
  const comparison = (t: Token) => [T.EQ, T.EQEQ, T.LT, T.LTE, T.GT, T.GTE, T.NEQ, T.LIKE]
    .some(type => t.type === type);
  return !comparison(c.peek(1)) && !comparison(c.peek(-1)) && c.peek(1).value.toLowerCase() !== "in" &&
    c.peek(-1).type !== T.DOT && c.peek(1).type !== T.DOT;
}

function sourceOrPredicate(
  cursor: CommandParser, body: ParsedCommandBody, head: Token, name: string, result: ValidationResult,
): void {
  const from = head.value.toUpperCase() === "FROM";
  const fields: string[] = [];
  let depth = 0;
  let saw = false;
  while (!cursor.atCommandBoundary()) {
    if (!depth && groupHead(cursor)) break;
    if (from && !depth && cursor.match(T.WHERE)) break;
    saw = true;
    if (from && cursor.readOption(body.options)) continue;
    if (from) {
      const f = cursor.fieldSlot();
      if (f) {
        fields.push(f.value);
        continue;
      }
    }
    const t = cursor.advance();
    if (t.type === T.LPAREN) depth++;
    if (t.type === T.RPAREN && depth) depth--;
  }
  const key = from ? "FROM" : "WHERE";
  // The search predicate attaches separately to cmd.predicate with its own grammar.
  if (from && !saw) report(result, head, name, "stats.group", "FROM requires a data source");
  body.clauses[key] = { keyword: key, fields, start: head.start, end: cursor.peek(-1).end };
}

function group(
  c: CommandParser, head: Token, body: ParsedCommandBody, name: string, result: ValidationResult,
): void {
  const key = head.type === T.OVER ? "OVER" : "BY";
  const clause: Clause = { keyword: key, fields: [], start: head.start, end: head.end };
  const duplicate = Object.hasOwn(body.clauses, key);
  if (duplicate) report(result, head, name, "stats.duplicate", "Repeated " + key + " clause", key);
  else body.clauses[key] = clause;
  let afterComma = false;
  while (!c.atCommandBoundary()) {
    // 'by by, output' groups on two legal keyword-named fields.
    if (clause.fields.length && !afterComma && (groupHead(c) || c.match(T.WHERE))) break;
    if (c.readOption(body.options)) continue;
    const token = c.fieldSlot();
    if (!token) {
      const extra = c.advance();
      report(result, extra, name, "stats.group", "Expected a grouping field");
      continue;
    }
    if (token.value.includes("*")) {
      report(result, token, name, "stats.wildcard", key + " cannot group on a wildcard field", token.value);
    }
    clause.fields.push(token.value);
    clause.end = token.end;
    afterComma = c.match(T.COMMA);
    if (afterComma) c.advance();
  }
  if (!clause.fields.length || afterComma) {
    report(result, afterComma ? c.peek(-1) : head, name, "stats.group", key + " requires a field list");
  }
}

export function parseStatsBody(
  cursor: CommandParser, name: string, start: Token, body: ParsedCommandBody, result: ValidationResult,
): void {
  const [aggregates, unexpected, errors] = cursor.parseStatsArgs(body.options, name);
  body.aggregations = aggregates;
  for (const t of unexpected) {
    addError(result, "SPL008", "Unexpected token '" + t.value + "' in " + name + " command",
      t.start, t.end, undefined, { reasonId: "command.unexpected", params: { command: name, key: t.value } });
  }
  for (const [code, message, begin, end] of errors) {
    const found = aggregates.find(a => a.start.offset === begin.offset);
    const reasonId = code === "SPL020" ? "function.arity" : code === "SPL021" ? "function.context"
      : code === "SPL023" ? "function.unknown" : code === "SPL009" ? "stats.unclosed" : "syntax.expression";
    addError(result, code, message, begin, end, undefined, {
      reasonId, params: { command: name, key: found?.function, count: found?.args.length },
    });
  }
  if (!aggregates.length && !errors.length && !unexpected.length && cursor.peek(-1).type !== T.MACRO) {
    addError(result, "SPL014", name + " requires at least one aggregation", start.start, start.end,
      undefined, { reasonId: "command.required", params: { command: name, key: "aggregation" } });
  }
  for (const a of aggregates) {
    if (name === "tstats") validateTstats(a, result);
    body.args.push({ value: a.function, start: a.start, end: a.end });
  }
  while (!cursor.atCommandBoundary()) {
    if (cursor.readOption(body.options)) continue;
    const head = cursor.advance();
    if (head.type === T.WHERE || head.value.toUpperCase() === "FROM") {
      sourceOrPredicate(cursor, body, head, name, result);
    } else if (head.type === T.BY || head.type === T.OVER || head.value.toLowerCase() === "groupby") {
      group(cursor, head, body, name, result);
    } else {
      report(result, head, name, "stats.group", "Unexpected token after aggregation");
    }
  }
  if (name === "tstats" && /^\d+(?:\.\d+)?(?:us|ms|cs|ds|microseconds?|milliseconds?)$/i.test(String(body.options.span))) {
    report(result, cursor.optionSpans.span ?? start, name, "tstats.span", "tstats span does not support sub-second units", String(body.options.span));
  }
}
