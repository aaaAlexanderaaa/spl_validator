// Role: Split classic SPL into stages, schedule nested pipelines and bind predicates in postorder.
import type { Command, Pipeline } from "./ast.js";
import { type Token, TokenType as T, pos } from "./tokens.js";
import { addError, type ValidationResult } from "./models/result.js";
import { DEFAULT_REGISTRY, type Registry } from "./registry.js";
import { extractSubsearches } from "./parseSimple/helpers.js";
import { parseLeadingCommand, type SubPipelineParser } from "./parseSimple/leadingCommand.js";
import { parsePipedCommandBody } from "./parseSimple/commandHandlers.js";
import { attachSearchPredicate } from "./validateSearch.js";

function pipedCommand(
  tokens: Token[], result: ValidationResult, registry: Registry, parseChild: SubPipelineParser,
): Command {
  const first = tokens[0]!;
  const last = tokens.at(-1)!;
  const macro = first.type === T.MACRO;
  const name = macro ? "macro" : first.value;
  const canonical = registry.canonicalCommandName(name);
  const preserve = registry.evalExpressionCommands.has(canonical) ||
    registry.statsAggregationCommands.has(canonical);
  const [branches, body] = extractSubsearches(
    tokens.slice(1), result, (t, r) => parseChild(t, r, registry), preserve, canonical,
  );
  const parsed = macro || canonical === "search"
    ? { args: macro ? [{ value: first.value, start: first.start, end: first.end }] : [],
        options: {}, clauses: {}, aggregations: [] }
    : parsePipedCommandBody(name, body, first, last, result, registry);
  return {
    name, start: first.start, end: last.end, ...parsed, subsearch: branches[0] ?? null,
    ...(branches.length > 1 ? { subsearches: branches } : {}),
  };
}

function readFrame(
  tokens: Token[], pipeline: Pipeline, result: ValidationResult, registry: Registry,
  parseChild: SubPipelineParser, predicates: Array<[Command, Token[]]>,
): void {
  const { commands } = pipeline;
  let i = 0;
  while (i < tokens.length && tokens[i]!.type !== T.EOF) {
    const pipe = tokens[i]!.type === T.PIPE ? tokens[i++] : undefined;
    const first = tokens[i];
    if (pipe && (!first || ![T.IDENTIFIER, T.WHERE, T.MACRO].some(type => type === first.type))) {
      // Do not consume a second pipe: it can already be the next valid boundary.
      const location = !first || first.type === T.EOF ? pipe : first;
      addError(result, "SPL006", "Expected command name after pipe, got " + (first?.type ?? T.EOF),
        location.start, location.end, undefined, { reasonId: "command.missing" });
      while (i < tokens.length && tokens[i]!.type !== T.PIPE && tokens[i]!.type !== T.EOF) i++;
      continue;
    }
    let depth = 0;
    const start = i;
    while (i < tokens.length && tokens[i]!.type !== T.EOF) {
      const t = tokens[i]!.type;
      if (t === T.PIPE && !depth) break;
      if (t === T.LBRACKET) depth++;
      if (t === T.RBRACKET && depth) depth--;
      i++;
    }
    const segment = tokens.slice(start, i);
    const cmd = pipe ? pipedCommand(segment, result, registry, parseChild)
      : parseLeadingCommand(segment, result, registry, parseChild);
    if (cmd) {
      commands.push(cmd);
      predicates.push([cmd, segment]);
    }
  }
  if (commands.length) {
    pipeline.start = commands[0]!.start;
    pipeline.end = commands.at(-1)!.end;
  }
}

export function parseSimple(
  tokens: Token[],
  result: ValidationResult,
  registry: Registry = DEFAULT_REGISTRY,
): Pipeline | null {
  if (!tokens.length) return null;
  if (tokens[0]!.type === T.PIPE && (!tokens[1] || tokens[1].type === T.EOF)) {
    addError(result, "SPL005", "Empty pipeline - no commands found", tokens[0]!.start, tokens[0]!.end,
      undefined, { reasonId: "source.empty" });
    return null;
  }
  // A branch never depends on the parser's JavaScript call stack. Its own
  // tokens and original coordinates travel with the pending pipeline.
  const frames: Array<[Token[], Pipeline]> = [];
  const predicates: Array<[Command, Token[]]> = [];
  const enqueue = (input: Token[]): Pipeline => {
    const start = input[0]?.start ?? pos(1, 1, 0);
    const pipeline: Pipeline = { start, end: input.at(-1)?.end ?? start, commands: [] };
    frames.push([input, pipeline]);
    return pipeline;
  };
  const root = enqueue(tokens);
  while (frames.length) {
    const [input, pipeline] = frames.pop()!;
    readFrame(input, pipeline, result, registry, enqueue, predicates);
  }
  // Attach children before parents (an IN list can inspect a child's return shape).
  for (let i = predicates.length - 1; i >= 0; i--) {
    const [cmd, segment] = predicates[i]!;
    attachSearchPredicate(cmd, segment, result, registry);
  }
  if (root.commands.length) return root;
  if (tokens[0]!.type === T.EOF) {
    addError(result, "SPL005", "Empty pipeline - no commands found", root.start, root.end,
      undefined, { reasonId: "source.empty" });
  }
  return null;
}
