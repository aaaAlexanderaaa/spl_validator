// Role: Parse leading pipeline commands (implicit search, explicit generating command, or invalid non-generating first command).
import type { Argument, Clause, Command, Pipeline, Subsearch } from "../ast.js";
import { CommandParser } from "../parser/commandParser.js";
import { ParseError } from "../parser/parseError.js";
import { type Token, TokenType } from "../tokens.js";
import { addError } from "../models/result.js";
import type { ValidationResult } from "../models/result.js";
import type { Registry } from "../registry.js";
import { appendMissingPipeError, extractSingleSubsearch, scanSearchKvOptions } from "./helpers.js";

export type SubPipelineParser = (
  tokens: Token[],
  result: ValidationResult,
  registry: Registry,
) => Pipeline | null;

export function parseLeadingCommand(
  cmdTokens: Token[],
  result: ValidationResult,
  registry: Registry,
  parseSub: SubPipelineParser,
): Command | null {
  if (!cmdTokens.length) return null;

  const firstToken = cmdTokens[0]!;
  const startPos = firstToken.start;
  const endPos = cmdTokens[cmdTokens.length - 1]!.end;
  const options: Record<string, unknown> = {};
  const clauses: Record<string, Clause> = {};
  const args: Argument[] = [];
  const parseChild = (t: Token[], r: ValidationResult) => parseSub(t, r, registry);

  if (firstToken.type === TokenType.IDENTIFIER) {
    const cmdName = firstToken.value.toLowerCase();
    if (registry.isKnownCommand(cmdName) && !registry.isGeneratingCommand(cmdName)) {
      return {
        name: firstToken.value,
        start: firstToken.start,
        end: endPos,
        options: {},
        clauses: {},
        args: [],
        aggregations: [],
        subsearch: null,
      };
    }

    if (registry.isKnownCommand(cmdName)) {
      let subsearch: Subsearch | null = null;
      let argToks = cmdTokens.slice(1);
      if (cmdTokens.length > 1) {
        const [ss, rem] = extractSingleSubsearch(cmdTokens.slice(1), result, parseChild);
        subsearch = ss;
        argToks = rem;
      }
      parseSearchLikeArgs(argToks, options, args, result, cmdName === "search", true);
      return {
        name: firstToken.value,
        start: firstToken.start,
        end: endPos,
        options,
        clauses,
        args,
        aggregations: [],
        subsearch,
      };
    }

    const [subsearch, argToks] = extractSingleSubsearch(cmdTokens, result, parseChild);
    parseSearchLikeArgs(argToks, options, args, result, true, true);
    return {
      name: "search",
      start: startPos,
      end: endPos,
      options,
      clauses,
      args,
      aggregations: [],
      subsearch,
    };
  }

  const [subsearch, argToks] = extractSingleSubsearch(cmdTokens, result, parseChild);
  parseSearchLikeArgs(argToks, options, args, result, true, false);
  return {
    name: "search",
    start: startPos,
    end: endPos,
    options,
    clauses,
    args,
    aggregations: [],
    subsearch,
  };
}

function parseSearchLikeArgs(
  argToks: Token[],
  options: Record<string, unknown>,
  args: Argument[],
  result: ValidationResult,
  scanKv: boolean,
  checkMissingPipe: boolean,
): void {
  const cmdParser = new CommandParser(argToks);
  try {
    Object.assign(options, cmdParser.parseOptions());
    const remaining = cmdParser.getRemainingTokens();
    for (const tok of remaining) {
      args.push({ start: tok.start, end: tok.end, value: tok.value });
    }
    if (scanKv) {
      Object.assign(options, scanSearchKvOptions(remaining));
    }
    if (checkMissingPipe && remaining[0]) {
      appendMissingPipeError(result, remaining[0]);
    }
  } catch (e) {
    if (e instanceof ParseError) {
      addError(result, "SPL011", e.message, e.position, e.position);
    } else {
      throw e;
    }
  }
}
