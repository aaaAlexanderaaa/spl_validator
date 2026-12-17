// Role: Command-slot grammar and the legacy standalone aggregation parser, bound to one registry.
import type { Aggregation, Clause } from "../ast.js";
import { DEFAULT_REGISTRY, type Registry } from "../registry.js";
import { type Position, type Token, TokenType as T } from "../tokens.js";
import { ExpressionParser } from "./expressionParser.js";
import { ParseError } from "./parseError.js";

type FunctionProblem = [code: string, message: string, start: Position, end: Position];

export function isAggregateCommand(name: string, registry: Registry): boolean {
  if (["top", "rare", "sitop", "sirare"].includes(name)) return false;
  return registry.statsAggregationCommands.has(name) ||
    ["sistats", "sichart", "sitimechart", "tstats", "mstats", "geostats"].includes(name);
}

export class CommandParser extends ExpressionParser {
  constructor(tokens: Token[], private readonly registry: Registry = DEFAULT_REGISTRY) {
    super(tokens);
  }

  parseOptions(): Record<string, unknown> {
    const options: Record<string, unknown> = {};
    while (this.readOption(options, true)) { /* contiguous assignments */ }
    return options;
  }

  parseFieldList(): string[] {
    const fields: string[] = [];
    while (!this.atCommandBoundary() && !this.optionAhead()) {
      if (fields.length && this.match(T.BY, T.OVER)) break;
      const field = this.fieldSlot();
      if (!field) break;
      fields.push(field.value);
      if (this.match(T.COMMA)) this.advance();
    }
    return fields;
  }

  parseByClause(): Clause | null {
    if (!this.match(T.BY)) return null;
    const by = this.advance();
    const fields = this.parseFieldList();
    return { keyword: "BY", fields, start: by.start, end: this.peek(-1).end };
  }

  atStatsTail(command: string): boolean {
    if (this.match(T.BY, T.OVER, T.WHERE)) return true;
    return (command === "tstats" || command === "mstats") && this.match(T.IDENTIFIER) &&
      ["from", "groupby"].includes(this.current().value.toLowerCase());
  }

  parseStatsArgs(
    options: Record<string, unknown> = {}, command = "stats",
  ): [Aggregation[], Token[], FunctionProblem[]] {
    const aggregates: Aggregation[] = [];
    const unexpected: Token[] = [];
    const problems: FunctionProblem[] = [];
    let comma: Token | undefined;
    while (!this.atCommandBoundary() && !this.atStatsTail(command)) {
      if (this.readOption(options)) continue;
      if (this.match(T.MACRO)) {
        this.advance();
        comma = undefined;
        continue;
      }
      if (this.match(T.COMMA)) {
        if (!aggregates.length || comma) unexpected.push(this.current());
        comma = this.advance();
        continue;
      }
      comma = undefined;
      const start = this.index;
      let aggregate;
      try {
        aggregate = this.parseAggregation();
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        const fn = this.tokens[start]!;
        let depth = 0;
        for (let i = start; i < this.tokens.length; i++) {
          if (this.tokens[i]!.type === T.LPAREN) depth++;
          if (this.tokens[i]!.type === T.RPAREN) depth--;
        }
        if (depth > 0) {
          problems.push(["SPL009", "Unclosed parentheses in " + fn.value + " aggregation", fn.start, this.tokens.at(-1)!.end]);
        } else {
          problems.push(["SPL011", e.message, e.position, this.current().end]);
        }
        // The next stage is parsed independently, even if this aggregate was incomplete.
        this.getRemainingTokens();
        break;
      }
      if (!aggregate) {
        unexpected.push(this.advance());
        continue;
      }
      const { function: name, args, start: begin, end } = aggregate;
      const context = this.registry.validateFunctionContext(name, "stats");
      const arity = this.registry.validateFunctionArity(name, args.length, "stats");
      if (!this.registry.isKnownFunction(name)) problems.push(["SPL023", "Unknown function '" + name + "'", begin, end]);
      else if (context) problems.push(["SPL021", context, begin, end]);
      else if (arity) problems.push(["SPL020", arity, begin, end]);
      aggregates.push(aggregate);
    }
    if (comma) unexpected.push(comma);
    return [aggregates, unexpected, problems];
  }
}
