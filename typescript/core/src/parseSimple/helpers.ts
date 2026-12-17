// Role: Extract only bracketed pipelines, preserving array literals and the parent grammar's branch role.
import type { Pipeline, Subsearch, SubsearchRole } from "../ast.js";
import { addError, type ValidationResult } from "../models/result.js";
import { type Token, TokenType as T } from "../tokens.js";

export function branchRole(parent: string, scalar = false): SubsearchRole {
  switch (parent) {
    case "join": return "relation";
    case "append": return "rowAppend";
    case "appendcols": return "colAppend";
    case "appendpipe": return "inherit";
    case "multisearch": return "streamBranch";
    case "union": return "unionBranch";
    case "foreach": return "template";
    case "eval": case "fieldformat": case "where": return "scalar";
    default: return scalar ? "scalar" : "predicate";
  }
}

export function extractSubsearches(
  argTokens: Token[],
  result: ValidationResult,
  parseChild: (tokens: Token[], r: ValidationResult) => Pipeline | null,
  preservePlaceholder = false,
  parent = "search",
): [Subsearch[], Token[]] {
  const subsearches: Subsearch[] = [];
  const remaining: Token[] = [];
  const calls: Array<{ name: string; arg: number }> = [];
  let objectDepth = 0;
  for (let i = 0; i < argTokens.length; i++) {
    const token = argTokens[i]!;
    const previous = argTokens[i - 1];
    if (token.type === T.LBRACE) objectDepth++;
    if (token.type === T.RBRACE && objectDepth) objectDepth--;
    if (objectDepth) {
      remaining.push(token);
      continue;
    }
    const call = calls.at(-1);
    if (token.type === T.LPAREN) calls.push({ name: previous?.value.toLowerCase() ?? "", arg: 0 });
    if (token.type === T.RPAREN) calls.pop();
    if (token.type === T.COMMA && call) call.arg++;
    if (token.type === T.RBRACKET) {
      addError(result, "SPL011", "Unexpected closing subsearch bracket ']'", token.start, token.end,
        undefined, { reasonId: "subsearch.bracket" });
      continue;
    }
    if (token.type !== T.LBRACKET) {
      remaining.push(token);
      continue;
    }

    let depth = 1;
    let end = i + 1;
    while (end < argTokens.length) {
      if (argTokens[end]!.type === T.LBRACKET) depth++;
      if (argTokens[end]!.type === T.RBRACKET && --depth === 0) break;
      end++;
    }
    if (depth) {
      addError(result, "SPL011", "Unclosed subsearch bracket '['", token.start, token.end,
        "Add a closing ']' for the subsearch", { reasonId: "subsearch.bracket" });
      break;
    }

    const inner = argTokens.slice(i + 1, end);
    const close = argTokens[end]!;
    if (call?.name === "json_delete" && call.arg > 0 &&
        inner.every(t => t.type === T.STRING || t.type === T.COMMA)) {
      // Let the expression grammar enforce quoting, commas and nonempty values.
      for (let pos = i; pos <= end; pos++) remaining.push(argTokens[pos]!);
      i = end;
      continue;
    }

    const scalar = calls.some(c => c.name === "in" || c.name === "eval") ||
      previous?.value.toLowerCase() === "in" ||
      [T.EQ, T.EQEQ, T.LT, T.LTE, T.GT, T.GTE, T.NEQ].some(type => previous?.type === type);
    const role = branchRole(parent, scalar);
    let pipeline: Pipeline | null = null;
    if (inner.length) {
      // These two grammars consume the caller's rows. An unprefixed "eval" is a
      // real command here, not a generating search or a list of search terms.
      const start = inner[0]!.start;
      if ((role === "inherit" || role === "template") && inner[0]!.type !== T.PIPE) {
        inner.unshift({ type: T.PIPE, value: "|", start, end: start });
      }
      const last = inner.at(-1)!.end;
      inner.push({ type: T.EOF, value: "", start: last, end: last });
      pipeline = parseChild(inner, result);
    }
    subsearches.push({ start: token.start, end: close.end, pipeline, role });
    if (preservePlaceholder) {
      remaining.push({ type: T.SUBSEARCH, value: "[subsearch]", start: token.start, end: close.end });
    }
    i = end;
  }
  return [subsearches, remaining];
}
