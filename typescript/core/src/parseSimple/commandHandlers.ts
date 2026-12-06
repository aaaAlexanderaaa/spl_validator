// Role: Specialized command-body parsers for stats-family, top/rare, eval, where, bin, and generic piped commands.
import type { Aggregation, Argument, Clause } from "../ast.js";
import { CommandParser } from "../parser/commandParser.js";
import { ExpressionParser } from "../parser/expressionParser.js";
import { ParseError } from "../parser/parseError.js";
import { type Token, TokenType } from "../tokens.js";
import { addError, addWarning } from "../models/result.js";
import type { ValidationResult } from "../models/result.js";
import type { Registry } from "../registry.js";
import {
  coalesceDottedIdentifiers,
  isPositionalArgToken,
  normalizePositionalArgTokens,
} from "./helpers.js";

export interface ParsedCommandBody {
  options: Record<string, unknown>;
  clauses: Record<string, Clause>;
  args: Argument[];
  aggregations: Aggregation[];
}

const STATS_FAMILY = new Set([
  "stats",
  "chart",
  "timechart",
  "eventstats",
  "streamstats",
  "sistats",
  "sichart",
  "sitimechart",
]);

export function parsePipedCommandBody(
  cmdName: string,
  argTokens: Token[],
  cmdStart: Token,
  cmdEnd: Token,
  result: ValidationResult,
  registry: Registry,
): ParsedCommandBody {
  const options: Record<string, unknown> = {};
  const clauses: Record<string, Clause> = {};
  const args: Argument[] = [];
  let aggregations: Aggregation[] = [];
  const canonical = registry.canonicalCommandName(cmdName);

  const cmdParser = new CommandParser(argTokens);
  try {
    if (STATS_FAMILY.has(canonical)) {
      aggregations = parseStatsBody(cmdName, argTokens, cmdParser, options, clauses, args, result);
    } else if (canonical === "top" || canonical === "rare") {
      parseTopRareBody(cmdParser, cmdStart, cmdEnd, options, clauses, args);
    } else if (canonical === "eval") {
      parseEvalBody(argTokens, cmdStart, cmdEnd, args, result);
    } else if (canonical === "where") {
      parseWhereBody(argTokens, cmdStart, cmdEnd, args, result);
    } else if (canonical === "bin") {
      parseBinBody(argTokens, cmdStart, cmdEnd, options, args, result, registry);
    } else {
      parseGenericBody(cmdParser, cmdStart, cmdEnd, options, clauses, args);
    }
  } catch (e) {
    if (e instanceof ParseError) {
      addError(result, "SPL011", e.message, e.position, e.position);
    } else {
      throw e;
    }
  }

  return { options, clauses, args, aggregations };
}

function parseStatsBody(
  cmdName: string,
  argTokens: Token[],
  cmdParser: CommandParser,
  options: Record<string, unknown>,
  clauses: Record<string, Clause>,
  args: Argument[],
  result: ValidationResult,
): Aggregation[] {
  for (const tok of argTokens) {
    if (tok.type === TokenType.IDENTIFIER || tok.type === TokenType.AS) {
      args.push({ start: tok.start, end: tok.end, value: tok.value });
    }
  }
  Object.assign(options, cmdParser.parseOptions());
  const [aggregations, unexpected, fnErrs] = cmdParser.parseStatsArgs();
  for (const tok of unexpected) {
    addError(
      result,
      "SPL008",
      `Unexpected identifier '${tok.value}' in ${cmdName} command`,
      tok.start,
      tok.end,
      "Check syntax: this may be a typo or misplaced argument",
    );
  }
  for (const [code, message, st, en] of fnErrs) {
    addError(result, code, message, st, en);
  }
  const byClause = cmdParser.parseByClause();
  if (byClause) clauses.BY = byClause;
  return aggregations;
}

function parseTopRareBody(
  cmdParser: CommandParser,
  cmdStart: Token,
  cmdEnd: Token,
  options: Record<string, unknown>,
  clauses: Record<string, Clause>,
  args: Argument[],
): void {
  Object.assign(options, cmdParser.parseOptions());
  const remaining = normalizePositionalArgTokens(cmdParser.getRemainingTokens());
  let k = 0;
  if (k < remaining.length && remaining[k]!.type === TokenType.NUMBER && !("limit" in options)) {
    const parsed = parseInt(remaining[k]!.value, 10);
    options["limit"] = Number.isNaN(parsed) ? remaining[k]!.value : parsed;
    k += 1;
  }
  const targetTokens: Token[] = [];
  const byTokens: Token[] = [];
  while (k < remaining.length) {
    const tok = remaining[k]!;
    if (tok.type === TokenType.BY) {
      byTokens.push(...remaining.slice(k + 1));
      break;
    }
    targetTokens.push(tok);
    k += 1;
  }
  for (const item of coalesceDottedIdentifiers(targetTokens)) {
    if (typeof item === "string") {
      args.push({ start: cmdStart.start, end: cmdEnd.end, value: item });
    } else if (item.type === TokenType.IDENTIFIER) {
      args.push({ start: item.start, end: item.end, value: item.value });
    }
  }
  if (byTokens.length) {
    const byFields: string[] = [];
    for (const item of coalesceDottedIdentifiers(byTokens)) {
      if (typeof item === "string") byFields.push(item);
      else if (item.type === TokenType.IDENTIFIER) byFields.push(item.value);
    }
    if (byFields.length) {
      clauses.BY = {
        keyword: "BY",
        fields: byFields,
        start: byTokens[0]!.start,
        end: byTokens[byTokens.length - 1]!.end,
      };
    }
  }
}

function parseEvalBody(
  argTokens: Token[],
  cmdStart: Token,
  cmdEnd: Token,
  args: Argument[],
  result: ValidationResult,
): void {
  if (!argTokens.length) {
    addError(
      result,
      "SPL014",
      "eval is missing required assignments",
      cmdStart.start,
      cmdEnd.end,
      'Example: | eval status=if(code>=400,"error","ok")',
    );
    return;
  }

  const exprParser = new ExpressionParser(argTokens);
  while (!exprParser.atEnd()) {
    if (exprParser.match(TokenType.MACRO)) {
      const tok = exprParser.advance();
      addWarning(
        result,
        "SPL053",
        "Macro used inside eval; skipping further eval validation (macro expansion is not supported)",
        tok.start,
        tok.end,
        "Supply macros.conf in ProjectContext to expand macros before validation.",
      );
      break;
    }
    let assignment;
    try {
      assignment = exprParser.parseAssignment();
    } catch (e) {
      if (e instanceof ParseError) {
        addError(result, "SPL011", e.message, e.position, e.position);
        if (!exprParser.atEnd()) exprParser.advance();
        continue;
      }
      throw e;
    }
    if (assignment === null) {
      const startToken = exprParser.current();
      try {
        exprParser.parseExpression();
      } catch (e) {
        if (e instanceof ParseError) {
          addError(result, "SPL011", e.message, e.position, e.position);
          exprParser.advance();
        }
      }
      addError(
        result,
        "SPL010",
        "eval requires assignment syntax: <field>=<expression>",
        startToken.start,
        startToken.end,
        'Example: | eval status=if(code>=400,"error","ok")',
      );
    } else {
      args.push({ start: assignment.start, end: assignment.end, value: assignment });
    }
    if (exprParser.atEnd()) break;
    if (exprParser.match(TokenType.COMMA)) {
      exprParser.advance();
      if (exprParser.atEnd()) {
        addError(
          result,
          "SPL011",
          "Trailing comma in eval assignment list",
          cmdStart.start,
          cmdEnd.end,
          "Remove the trailing comma",
        );
        break;
      }
      continue;
    }
    if (exprParser.match(TokenType.MACRO)) {
      const tok = exprParser.advance();
      addWarning(
        result,
        "SPL053",
        "Macro used inside eval; skipping further eval validation (macro expansion is not supported)",
        tok.start,
        tok.end,
        "Supply macros.conf in ProjectContext to expand macros before validation.",
      );
      break;
    }
    const nextTok = exprParser.current();
    addError(
      result,
      "SPL010",
      "Expected ',' between eval assignments",
      nextTok.start,
      nextTok.end,
      "Use: | eval a=1, b=2",
    );
  }
}

function parseWhereBody(
  argTokens: Token[],
  cmdStart: Token,
  cmdEnd: Token,
  args: Argument[],
  result: ValidationResult,
): void {
  if (!argTokens.length) {
    addError(
      result,
      "SPL014",
      "where is missing a required expression",
      cmdStart.start,
      cmdEnd.end,
      "Example: | where status>=400",
    );
    return;
  }
  const exprParser = new ExpressionParser(argTokens);
  try {
    const expr = exprParser.parseExpression();
    args.push({ start: expr.start, end: expr.end, value: expr });
    if (!exprParser.atEnd()) {
      const extra = exprParser.current();
      if (extra.type === TokenType.MACRO) {
        const tok = exprParser.advance();
        addWarning(
          result,
          "SPL053",
          "Macro used inside where; skipping further where validation (macro expansion is not supported)",
          tok.start,
          tok.end,
          "Supply macros.conf in ProjectContext to expand macros before validation.",
        );
      } else {
        addError(
          result,
          "SPL011",
          "Trailing tokens after where expression",
          extra.start,
          extra.end,
          "Remove trailing tokens or add the missing operator/parenthesis",
        );
      }
    }
  } catch (e) {
    if (e instanceof ParseError) {
      addError(result, "SPL011", e.message, e.position, e.position);
    } else {
      throw e;
    }
  }
}

function parseBinBody(
  binTokens: Token[],
  cmdStart: Token,
  cmdEnd: Token,
  options: Record<string, unknown>,
  args: Argument[],
  result: ValidationResult,
  registry: Registry,
): void {
  const consumed = new Set<number>();
  let idx = 0;
  while (idx + 2 < binTokens.length) {
    const t0 = binTokens[idx]!;
    const t1 = binTokens[idx + 1]!;
    const t2 = binTokens[idx + 2]!;
    if (t0.type === TokenType.IDENTIFIER && t1.type === TokenType.EQ) {
      const key = t0.value;
      if (t2.type === TokenType.STRING) options[key] = t2.value;
      else if (t2.type === TokenType.NUMBER) {
        options[key] = !t2.value.includes(".") ? parseInt(t2.value, 10) : parseFloat(t2.value);
      } else if (t2.type === TokenType.TRUE || t2.type === TokenType.FALSE) {
        options[key] = t2.type === TokenType.TRUE;
      } else {
        options[key] = t2.value;
      }
      consumed.add(idx);
      consumed.add(idx + 1);
      consumed.add(idx + 2);
      idx += 3;
      continue;
    }
    idx += 1;
  }

  let fieldTok: Token | null = null;
  for (let iTok = 0; iTok < binTokens.length; iTok++) {
    if (consumed.has(iTok)) continue;
    const tok = binTokens[iTok]!;
    if (tok.type === TokenType.AS) continue;
    if (tok.type === TokenType.IDENTIFIER) {
      fieldTok = tok;
      consumed.add(iTok);
      break;
    }
  }
  if (fieldTok === null) {
    addError(
      result,
      "SPL010",
      "bin requires a target field (e.g. _time)",
      cmdStart.start,
      cmdEnd.end,
      "Example: | bin span=1d _time",
    );
  } else {
    args.push({ start: fieldTok.start, end: fieldTok.end, value: fieldTok.value });
  }

  for (let iTok = 0; iTok < binTokens.length; iTok++) {
    if (consumed.has(iTok)) continue;
    const tok = binTokens[iTok]!;
    if (tok.type === TokenType.AS) {
      consumed.add(iTok);
      let aliasTok: Token | null = null;
      for (let j = iTok + 1; j < binTokens.length; j++) {
        if (consumed.has(j)) continue;
        if (binTokens[j]!.type === TokenType.IDENTIFIER) {
          aliasTok = binTokens[j]!;
          consumed.add(j);
          break;
        }
      }
      if (aliasTok === null) {
        addError(
          result,
          "SPL010",
          "bin AS requires a field name after AS",
          tok.start,
          tok.end,
          "Example: | bin span=1d _time AS day",
        );
      }
      break;
    }
  }

  const leftovers = binTokens.filter((_, i) => !consumed.has(i));
  if (leftovers.length) {
    const first = leftovers[0]!;
    if (first.type === TokenType.IDENTIFIER && registry.isKnownCommand(first.value)) {
      addError(
        result,
        "SPL012",
        `Missing pipe '|' before command '${first.value}'`,
        first.start,
        first.end,
        `Did you forget a pipe '|' before '${first.value}'?`,
      );
    } else {
      addError(
        result,
        "SPL008",
        `Unexpected token '${first.value}' in bin command`,
        first.start,
        first.end,
        "Check bin syntax: bin (<options>)* <field> (AS <field>)?",
      );
    }
  }
}

function parseGenericBody(
  cmdParser: CommandParser,
  cmdStart: Token,
  cmdEnd: Token,
  options: Record<string, unknown>,
  clauses: Record<string, Clause>,
  args: Argument[],
): void {
  Object.assign(options, cmdParser.parseOptions());
  const byClause = cmdParser.parseByClause();
  if (byClause) clauses.BY = byClause;
  const remaining = normalizePositionalArgTokens(cmdParser.getRemainingTokens());
  for (const item of coalesceDottedIdentifiers(remaining)) {
    if (typeof item === "string") {
      args.push({ start: cmdStart.start, end: cmdEnd.end, value: item });
    } else if (isPositionalArgToken(item)) {
      args.push({ start: item.start, end: item.end, value: item.value });
    }
  }
}
