// Role: Disambiguate leading classic command names from implicit search fields.
import type { Command, Pipeline } from "../ast.js";
import { type Token, TokenType as T } from "../tokens.js";
import type { ValidationResult } from "../models/result.js";
import type { Registry } from "../registry.js";
import { extractSubsearches } from "./helpers.js";
import { parsePipedCommandBody } from "./commandHandlers.js";
import { startsPredicate } from "../validateSearch.js";

export type SubPipelineParser = (
  tokens: Token[],
  result: ValidationResult,
  registry: Registry,
) => Pipeline | null;

export function parseLeadingCommand(
  tokens: Token[],
  result: ValidationResult,
  registry: Registry,
  parseSub: SubPipelineParser,
): Command | null {
  if (!tokens.length) return null;
  const first = tokens[0]!;
  const last = tokens.at(-1)!;
  if (tokens.length === 1 && first.type === T.MACRO) {
    return {
      name: "macro", start: first.start, end: first.end, options: {}, clauses: {},
      args: [{ value: first.value, start: first.start, end: first.end }], aggregations: [], subsearch: null,
    };
  }
  const explicit = (first.type === T.IDENTIFIER || first.type === T.WHERE) &&
    registry.isKnownCommand(first.value) && !startsPredicate(tokens);
  const name = explicit ? first.value : "search";
  const canonical = registry.canonicalCommandName(name);
  const [children, body] = extractSubsearches(
    tokens.slice(explicit ? 1 : 0), result, (t, r) => parseSub(t, r, registry),
    registry.evalExpressionCommands.has(canonical) || registry.statsAggregationCommands.has(canonical),
    canonical,
  );
  const parsed = canonical === "search" ? { options: {}, clauses: {}, args: [], aggregations: [] } :
    parsePipedCommandBody(name, body, first, last, result, registry);
  return {
    name, start: first.start, end: last.end, ...parsed,
    subsearch: children[0] ?? null,
    ...(children.length > 1 ? { subsearches: children } : {}),
  };
}
