// Role: Dispatch stage grammars, preserving the different meanings of keyword and expression slots.
import type { Aggregation, Argument, Clause, Expression, RenamePair } from "../ast.js";
import { CommandParser, isAggregateCommand } from "../parser/commandParser.js";
import { TokenCursor } from "../parser/tokenCursor.js";
import { ParseError } from "../parser/parseError.js";
import { addError, addWarning, type ValidationResult } from "../models/result.js";
import type { Registry } from "../registry.js";
import { type Token, TokenType as T } from "../tokens.js";
import { parseStatsBody } from "./statsBody.js";
import { parseDataWhere } from "./dataWhere.js";

export interface ParsedCommandBody {
  options: Record<string, unknown>;
  optionSpans?: Record<string, Span>;
  clauses: Record<string, Clause>;
  args: Argument[];
  aggregations: Aggregation[];
  renamePairs?: RenamePair[];
}

type Span = Pick<Token, "start" | "end">;

function argument(t: Span, value: unknown): Argument {
  return { start: t.start, end: t.end, value };
}

function problem(
  result: ValidationResult, t: Span, command: string, code: string, reasonId: string, message: string,
  field?: string, suggestion?: string,
): void {
  addError(result, code, message, t.start, t.end, suggestion, { reasonId, params: { command, field } });
}

export function parsePipedCommandBody(
  cmdName: string, argTokens: Token[], cmdStart: Token, _cmdEnd: Token,
  result: ValidationResult, registry: Registry,
): ParsedCommandBody {
  const body: ParsedCommandBody = { options: {}, clauses: {}, args: [], aggregations: [] };
  const name = registry.canonicalCommandName(cmdName);
  const parser = new CommandParser(argTokens, registry);
  try {
    if (isAggregateCommand(name, registry)) {
      parseStatsBody(parser, name, cmdStart, body, result);
    } else if (name === "eval" || name === "fieldformat" || name === "where") {
      expressionBody(parser, name, cmdStart, body, result);
    } else if (name === "rename") {
      renameBody(parser, body, result);
    } else if (name === "bin") {
      binBody(parser, body, cmdStart, result, registry);
    } else {
      genericBody(parser, name, body);
    }
  } catch (e) {
    if (!(e instanceof ParseError)) throw e;
    const hit = argTokens.find(t => t.start.offset === e.position.offset);
    const trailing = argTokens.at(-1);
    const missingOperand = name === "where" && trailing && e.position.offset === trailing.end.offset &&
      [T.EQ, T.EQEQ, T.NEQ, T.GT, T.GTE, T.LT, T.LTE, T.LIKE, T.AND, T.OR, T.XOR, T.NOT]
        .some(type => type === trailing.type);
    if (hit?.type !== T.ERROR) {
      addError(result, "SPL011", e.message, e.position, hit?.end ?? e.position, undefined,
        { reasonId: missingOperand ? "where.missingOperand" : "syntax.expression",
          params: { command: name, key: hit?.value, operator: missingOperand ? trailing?.value : undefined } });
    }
  }
  if (Object.keys(parser.optionSpans).length) body.optionSpans = parser.optionSpans;
  return body;
}

function partialMacro(macro: Token, name: string, result: ValidationResult, body: ParsedCommandBody): void {
  addWarning(result, "SPL053", "Unexpanded macro in " + name + "; expression analysis is partial",
    macro.start, macro.end, "Supply macros.conf in ProjectContext to expand macros before validation.",
    { reasonId: "macro.expression", params: { command: name } });
  const node: Expression = {
    kind: "Literal", type: "macro", value: macro.value, start: macro.start, end: macro.end,
  };
  body.args.push(argument(macro, node));
}

function expressionBody(
  p: CommandParser, name: string, start: Token, body: ParsedCommandBody, result: ValidationResult,
): void {
  if (p.atEnd()) {
    const what = name === "where" ? "an expression" : "an assignment";
    problem(result, start, name, "SPL014", "command.required", name + " requires " + what);
    return;
  }
  if (name === "where") {
    const expr = p.parseExpression();
    if (!p.atEnd() && !p.match(T.MACRO)) {
      problem(result, p.current(), name, "SPL011", "where.trailing", "Trailing tokens after where expression");
      return;
    }
    body.args.push(argument(expr, expr));
    if (p.match(T.MACRO)) partialMacro(p.advance(), name, result, body);
    return;
  }

  while (!p.atEnd()) {
    if (p.match(T.MACRO)) {
      partialMacro(p.advance(), name, result, body);
      if (!p.match(T.COMMA)) return;
      p.advance();
      continue;
    }
    const assignment = p.parseAssignment();
    if (!assignment) {
      problem(result, p.current(), name, "SPL010", "eval.assignment",
        name + " requires assignment syntax: <field>=<expression>");
      return;
    }
    body.args.push(argument(assignment, assignment));
    if (name === "fieldformat") {
      const v = assignment.value;
      Object.defineProperty(body.options, assignment.field_name, {
        value: v.kind === "Literal" ? v.value : v, enumerable: true, configurable: true,
      });
    }
    if (p.atEnd()) return;
    if (p.match(T.MACRO)) continue;
    if (!p.match(T.COMMA)) {
      const token = p.current();
      if (p.peek(1).type === T.EQ) {
        problem(result, token, name, "SPL010", "eval.separator", "Expected ',' between eval assignments",
          token.value, "Use: | eval a=1, b=2");
        continue;
      }
      problem(result, token, name, "SPL011", "syntax.expression", "Unexpected token after assignment: " + token.type);
      return;
    }
    const comma = p.advance();
    if (p.atEnd()) problem(result, comma, name, "SPL011", "eval.trailingComma", "Trailing comma in eval assignment list");
  }
}

function renameBody(p: CommandParser, body: ParsedCommandBody, result: ValidationResult): void {
  const used = new Set<string>();
  const pairs: RenamePair[] = [];
  body.renamePairs = pairs;
  while (!p.atEnd()) {
    const old = p.fieldSlot();
    if (!old) throw new ParseError("Expected a field to rename", p.current().start);
    p.consume(T.AS, "Expected AS in rename");
    const target = p.fieldSlot();
    if (!target) throw new ParseError("Expected a field after AS in rename", p.current().start);
    const pair = { start: old.start, end: target.end, old_name: old.value, new_name: target.value };
    pairs.push(pair);
    body.args.push(argument(old, old.value), argument(target, target.value));
    if (old.value.split("*").length !== target.value.split("*").length) {
      problem(result, pair, "rename", "SPL011", "rename.wildcard",
        "rename requires the same number of wildcards in source and destination", old.value);
    }
    if (used.has(old.value)) {
      problem(result, old, "rename", "SPL011", "rename.duplicate", "Cannot rename the same source twice", old.value);
    }
    used.add(old.value);
    if (p.match(T.COMMA)) {
      const comma = p.advance();
      if (p.atEnd()) throw new ParseError("Expected another rename pair", comma.start);
    }
  }
}

function binBody(
  p: CommandParser, body: ParsedCommandBody, start: Token, result: ValidationResult, registry: Registry,
): void {
  while (!p.atEnd()) {
    if (p.readOption(body.options)) continue;
    if (!body.args.length) {
      const field = p.fieldSlot();
      if (field) {
        body.args.push(argument(field, field.value));
        continue;
      }
    }
    if (p.match(T.AS) && body.args.length && !Object.hasOwn(body.options, "alias")) {
      const as = p.advance();
      const alias = p.fieldSlot();
      if (!alias) {
        problem(result, as, "bin", "SPL010", "bin.alias", "bin AS requires a field name after AS");
        return;
      }
      body.options.alias = alias.value;
      continue;
    }
    const extra = p.current();
    if (extra.type === T.IDENTIFIER && registry.isKnownCommand(extra.value)) {
      problem(result, extra, "bin", "SPL012", "command.missingPipe",
        "Missing pipe '|' before command '" + extra.value + "'", extra.value);
    } else {
      problem(result, extra, "bin", "SPL008", "command.unexpected", "Unexpected token in bin command", extra.value);
    }
    return;
  }
  if (!body.args.length) problem(result, start, "bin", "SPL010", "bin.target", "bin requires a target field");
}

function genericBody(p: CommandParser, name: string, body: ParsedCommandBody): void {
  const { options, clauses, args } = body;
  const top = ["top", "rare", "sitop", "sirare"].includes(name);
  let sign = "";
  let by: Clause | undefined;
  while (!p.atEnd()) {
    if (p.match(T.COMMA)) {
      p.advance();
      continue;
    }
    if ((name === "inputlookup" || name === "join") && p.match(T.WHERE) && !p.optionAhead()) {
      const head = p.advance();
      const remaining = p.getRemainingTokens();
      const dataset = name === "join" ? remaining.findIndex(t => t.type === T.IDENTIFIER &&
        /^(?:inputlookup|savedsearch|datamodel):./i.test(t.value)) : -1;
      if (dataset >= 0) {
        const source = new TokenCursor(remaining.splice(dataset));
        const token = source.fieldSlot()!;
        if (!source.atEnd()) throw new ParseError("Unexpected token after join dataset", source.current().start);
        args.push(argument(token, token.value));
      }
      clauses.WHERE = parseDataWhere(head, remaining, name === "join");
      return;
    }
    if (name === "regex" && !args.length && !p.match(T.STRING)) {
      const field = p.fieldSlot();
      if (!field || !p.match(T.EQ, T.NEQ)) throw new ParseError("Expected a regex field comparison", p.current().start);
      options.field = field.value;
      options.operator = p.advance().value;
      continue;
    }
    if (p.readOption(options, name === "return")) continue;
    if (top && p.match(T.BY) && args.length && !by) {
      const head = p.advance();
      by = clauses.BY = { keyword: "BY", fields: [], start: head.start, end: head.end };
      continue;
    }
    if (top && p.match(T.NUMBER) && !args.length && !("limit" in options)) {
      options.limit = Number(p.advance().value);
      continue;
    }
    if (p.match(T.PLUS, T.MINUS)) {
      sign = p.advance().value;
      continue;
    }
    const token = p.fieldSlot();
    if (!token) {
      p.advance();
      continue;
    }
    if (by) {
      by.fields.push(token.value);
      by.end = token.end;
      continue;
    }
    let value = token.value;
    let end = token.end;
    if ((name === "tojson" || name === "sort") && p.match(T.LPAREN)) {
      p.advance();
      const field = p.fieldSlot();
      if (!field) throw new ParseError("Expected a field name", p.current().start);
      end = p.consume(T.RPAREN, "Expected ')' after field name").end;
      value += "(" + field.value + ")";
    }
    args.push({ start: token.start, end, value: sign + value, ...(token.quote ? { quote: token.quote } : {}) });
    if (name !== "fields") sign = "";
  }
}
