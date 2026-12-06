// Role: Orchestrate SPL pipeline tokenization segments into a structured Pipeline AST with subsearch support.
import type { Aggregation, Argument, Clause, Command, Pipeline, Subsearch } from "./ast.js";
import { type Token, TokenType, pos } from "./tokens.js";
import { addError } from "./models/result.js";
import type { ValidationResult } from "./models/result.js";
import { DEFAULT_REGISTRY } from "./registry.js";
import type { Registry } from "./registry.js";
import { isCommandKeyword } from "./parseSimple/helpers.js";
import { parseLeadingCommand } from "./parseSimple/leadingCommand.js";
import { parsePipedCommandBody } from "./parseSimple/commandHandlers.js";

export function parseSimple(
  tokens: Token[],
  result: ValidationResult,
  registry: Registry = DEFAULT_REGISTRY,
): Pipeline | null {
  if (!tokens.length) return null;

  const commands: Command[] = [];
  let i = 0;

  if (tokens[0]!.type !== TokenType.PIPE) {
    const cmdTokens: Token[] = [];
    let bracketDepth = 0;
    while (i < tokens.length && tokens[i]!.type !== TokenType.EOF) {
      if (tokens[i]!.type === TokenType.PIPE && bracketDepth === 0) break;
      if (tokens[i]!.type === TokenType.LBRACKET) bracketDepth += 1;
      else if (tokens[i]!.type === TokenType.RBRACKET && bracketDepth > 0) bracketDepth -= 1;
      cmdTokens.push(tokens[i]!);
      i += 1;
    }

    const leading = parseLeadingCommand(cmdTokens, result, registry, parseSimple);
    if (leading) commands.push(leading);
  }

  while (i < tokens.length) {
    const token = tokens[i]!;
    if (token.type === TokenType.EOF) break;

    if (token.type !== TokenType.PIPE) {
      i += 1;
      continue;
    }

    i += 1;
    if (
      i < tokens.length &&
      (tokens[i]!.type === TokenType.IDENTIFIER ||
        isCommandKeyword(tokens[i]!.type) ||
        tokens[i]!.type === TokenType.MACRO)
    ) {
      const cmdStart = tokens[i]!;
      let cmdName = cmdStart.value;
      const cmdTokens: Token[] = [];
      let j = i;
      let bracketDepth = 0;
      while (j < tokens.length && tokens[j]!.type !== TokenType.EOF) {
        if (tokens[j]!.type === TokenType.PIPE && bracketDepth === 0) break;
        if (tokens[j]!.type === TokenType.LBRACKET) bracketDepth += 1;
        else if (tokens[j]!.type === TokenType.RBRACKET && bracketDepth > 0) bracketDepth -= 1;
        cmdTokens.push(tokens[j]!);
        j += 1;
      }
      const cmdEnd = j > i ? tokens[j - 1]! : cmdStart;
      i = j;

      const [subsearch, argTokens] = extractBracketSubsearch(cmdTokens.slice(1), result, registry);
      let options: Record<string, unknown> = {};
      let clauses: Record<string, Clause> = {};
      let args: Argument[] = [];
      let aggregations: Aggregation[] = [];

      if (cmdStart.type === TokenType.MACRO) {
        args.push({ start: cmdStart.start, end: cmdStart.end, value: cmdStart.value });
        cmdName = "macro";
      } else if (cmdTokens.length > 1) {
        const parsed = parsePipedCommandBody(cmdName, argTokens, cmdStart, cmdEnd, result, registry);
        options = parsed.options;
        clauses = parsed.clauses;
        args = parsed.args;
        aggregations = parsed.aggregations;
      }

      commands.push({
        name: cmdName,
        start: cmdStart.start,
        end: cmdEnd.end,
        options,
        clauses,
        args,
        aggregations,
        subsearch,
      });
    } else if (i < tokens.length && tokens[i]!.type !== TokenType.EOF) {
      addError(
        result,
        "SPL006",
        `Expected command name after pipe, got ${tokens[i]!.type}`,
        tokens[i]!.start,
        tokens[i]!.end,
      );
      i += 1;
    }
  }

  if (!commands.length) {
    addError(result, "SPL005", "Empty pipeline - no commands found", pos(1, 1, 0), pos(1, 1, 0));
    return null;
  }

  return {
    commands,
    start: commands[0]!.start,
    end: commands[commands.length - 1]!.end,
  };
}

function extractBracketSubsearch(
  argTokens: Token[],
  result: ValidationResult,
  registry: Registry,
): [Subsearch | null, Token[]] {
  let bracketStart: number | null = null;
  let bracketEnd: number | null = null;

  for (let idx = 0; idx < argTokens.length; idx++) {
    if (argTokens[idx]!.type === TokenType.LBRACKET) {
      bracketStart = idx;
      let depth = 1;
      for (let jdx = idx + 1; jdx < argTokens.length; jdx++) {
        if (argTokens[jdx]!.type === TokenType.LBRACKET) depth += 1;
        else if (argTokens[jdx]!.type === TokenType.RBRACKET) {
          depth -= 1;
          if (depth === 0) {
            bracketEnd = jdx;
            break;
          }
        }
      }
      break;
    }
  }

  if (bracketStart !== null && bracketEnd === null) {
    const startTok = argTokens[bracketStart]!;
    addError(
      result,
      "SPL011",
      "Unclosed subsearch bracket '['",
      startTok.start,
      startTok.end,
      "Add a closing ']' for the subsearch",
    );
    return [null, argTokens];
  }

  if (bracketStart !== null && bracketEnd !== null) {
    const inner = argTokens.slice(bracketStart + 1, bracketEnd);
    const lbr = argTokens[bracketStart]!;
    const rbr = argTokens[bracketEnd]!;
    let innerPipeline: Pipeline | null = null;
    if (inner.length) {
      const eofPos = inner[inner.length - 1]!.end;
      innerPipeline = parseSimple(
        [...inner, { type: TokenType.EOF, value: "", start: eofPos, end: eofPos }],
        result,
        registry,
      );
    }
    const remaining = argTokens.slice(0, bracketStart).concat(argTokens.slice(bracketEnd + 1));
    return [{ start: lbr.start, end: rbr.end, pipeline: innerPipeline }, remaining];
  }

  return [null, argTokens];
}
