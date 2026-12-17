// Role: Parse classic search predicates once, deriving validation, command options and filter nodes together.
import type { Command, Expression, Subsearch } from "./ast.js";
import type { Registry } from "./registry.js";
import { type Token, TokenType as T } from "./tokens.js";
import { addError, addWarning, type ValidationResult } from "./models/result.js";
import {
  combineFilterNodes, type FilterNode, makeInListNode, makeNotNode,
  makePredicateNode, makeRawTermNode, makeSubsearchNode,
} from "./analyzer/filterTreeTypes.js";

const comparison = (t?: Token) =>
  !!t && [T.EQ, T.EQEQ, T.NEQ, T.LT, T.LTE, T.GT, T.GTE, T.LIKE].some((kind) => t.type === kind);
const connective = (t?: Token) =>
  t?.type === T.OR && t.value === "OR" || t?.type === T.AND && t.value === "AND";
const inWord = (t?: Token) => t?.type === T.IDENTIFIER && t.value.toUpperCase() === "IN";

export function startsPredicate(tokens: Token[]): boolean {
  const next = tokens[1];
  return comparison(next) || next?.type === T.DOT || inWord(next) ||
    (next?.type === T.NOT && inWord(tokens[2]));
}

const timeUnit = /^(?:s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w[0-7]?|weeks?|mon|months?|q|qtrs?|quarters?|y|yrs?|years?)$/i;
function invalidTime(value: string): boolean {
  if (!/^(?:rt)?(?:[+-]\d|@)/i.test(value) || /[$`]/.test(value)) return false;
  const parts = value.replace(/^rt/i, "").match(/[+-]\d+(?:\.\d+)?[a-z]*|@[a-z]+\d?/gi);
  return !parts || parts.join("") !== value.replace(/^rt/i, "") ||
    parts.some((part) => {
      const unit = part.replace(/^(?:[+-]\d+(?:\.\d+)?|@)/, "");
      return unit !== "" && !timeUnit.test(unit);
    });
}

/** Only fold a provably single-row numeric return. A computed string may expand into search syntax. */
function constantReturn(sub?: Subsearch): string | undefined {
  const steps = sub?.pipeline?.commands;
  if (!steps || steps.length !== 3) return;
  const [make, assign, ret] = steps;
  if (make!.name.toLowerCase() !== "makeresults" || Number(make!.options.count ?? 1) !== 1 ||
      make!.options.data !== undefined || assign!.name.toLowerCase() !== "eval" ||
      ret!.name.toLowerCase() !== "return" || ret!.args.length !== 1 || assign!.args.length !== 1) return;
  const expr = assign!.args[0]!.value as Expression;
  if (expr.kind !== "Assignment" || ret!.args[0]!.value !== "$" + expr.field_name ||
      expr.value.kind !== "Literal" || typeof expr.value.value !== "number") return;
  return String(expr.value.value);
}

function collapseChildren(tokens: Token[], cmd: Command): Token[] {
  const children = cmd.subsearches ?? (cmd.subsearch ? [cmd.subsearch] : []);
  if (!children.length) return tokens;
  const result: Token[] = [];
  let i = 0;
  for (const child of children) {
    while (i < tokens.length && tokens[i]!.start.offset < child.start.offset) result.push(tokens[i++]!);
    result.push({ type: T.SUBSEARCH, value: "[subsearch]", start: child.start, end: child.end });
    while (i < tokens.length && tokens[i]!.start.offset < child.end.offset) i++;
  }
  return result.concat(tokens.slice(i));
}

function hasComparison(node?: FilterNode): boolean {
  return !!node && (node.kind === "predicate" || node.kind === "in_list" || !!node.children?.some(hasComparison));
}

class SearchParser {
  private cursor = 0;
  private seq = 0;
  private readonly source: string;
  private readonly byStart = new Map<number, Subsearch>();
  private readonly search: boolean;

  constructor(private tokens: Token[], private cmd: Command, private result: ValidationResult, isSearch: boolean) {
    this.source = result._lexSpl ?? result.spl;
    this.search = isSearch;
    for (const item of cmd.subsearches ?? (cmd.subsearch ? [cmd.subsearch] : [])) {
      this.byStart.set(item.start.offset, item);
    }
  }

  private uid() { return `p${this.cmd.start.offset}-${++this.seq}`; }
  private peek(step = 0): Token | undefined { return this.tokens[this.cursor + step]; }
  private take() { return this.tokens[this.cursor++]!; }
  private text(token: Token) { return this.source.slice(token.start.offset, token.end.offset); }

  private problem(reason: string, message: string, t: Token, params = {}) {
    addError(this.result, "SPL011", message, t.start, t.end, undefined, { reasonId: "search." + reason, params });
  }

  parse(): FilterNode | undefined {
    if (!this.peek()) return;
    const tree = this.conjunction();
    while (this.peek()) this.problem("unexpectedClose", "Unexpected closing ')' in search", this.take());
    return tree;
  }

  private operandRequired(op: Token): boolean {
    const next = this.peek();
    if (next && next.type !== T.RPAREN && !connective(next)) return true;
    this.problem("missingOperand", `Missing search condition after ${op.value}`, op, { operator: op.value });
    return false;
  }

  // In search, adjacency is AND, and OR binds more tightly than AND.
  private conjunction(): FilterNode {
    const items: FilterNode[] = [];
    while (this.peek() && this.peek()!.type !== T.RPAREN) {
      if (connective(this.peek())) {
        const op = this.take();
        if (!items.length || op.value === "OR") {
          this.problem("missingOperand", `Missing condition before ${op.value}`, op, { operator: op.value });
          continue;
        }
        if (!this.operandRequired(op)) break;
      }
      const terms = [this.primary()];
      while (this.peek()?.type === T.OR && this.peek()!.value === "OR") {
        const op = this.take();
        if (!this.operandRequired(op)) break;
        terms.push(this.primary());
      }
      items.push(combineFilterNodes(this.uid(), "or", terms));
    }
    return items.length ? combineFilterNodes(this.uid(), "and", items) :
      makeRawTermNode(this.uid(), "", this.peek()?.start, this.peek()?.end);
  }

  private primary(): FilterNode {
    const current = this.peek()!;
    if (current.type === T.NOT && !comparison(this.peek(1))) {
      if (current.value === "NOT" || current.value === "!") {
        this.take();
        if (this.operandRequired(current)) return makeNotNode(this.uid(), this.primary(), current.start);
        return makeRawTermNode(this.uid(), current.value, current.start, current.end);
      }
      addWarning(this.result, "BEST012", "Lowercase not is a search term, not the NOT operator.",
        current.start, current.end, undefined, { reasonId: "search.lowerNot" });
    }
    if (current.type === T.LPAREN) {
      const open = this.take();
      if (this.peek()?.type === T.RPAREN) this.problem("missingOperand", "Empty search group", open, { operator: "(" });
      const node = this.conjunction();
      if (this.peek()?.type === T.RPAREN) this.take();
      else this.problem("unclosedGroup", "Unclosed search group: expected ')'", open);
      return node;
    }
    const lhs = this.atom();
    if (lhs.type === T.SUBSEARCH) {
      return makeSubsearchNode(this.uid(), this.text(lhs).slice(1, -1), lhs.start, lhs.end);
    }
    if (this.peek()?.type === T.NOT && inWord(this.peek(1)) && this.peek(2)?.type === T.LPAREN) {
      this.problem("inNegation", "Use NOT <field> IN (...), not <field> NOT IN (...)", this.take());
    }
    if (inWord(this.peek()) && this.peek(1)?.type === T.LPAREN) return this.list(lhs);
    if (comparison(this.peek())) {
      const op = this.take();
      const next = this.peek();
      if (!next || next.type === T.RPAREN || next.type === T.COMMA || connective(next)) {
        this.problem("missingValue", `Expected a value after ${lhs.value}${op.value}`,
          { ...op, start: op.end }, { field: lhs.value });
        return makePredicateNode(this.uid(), lhs.value, op.value, "", lhs.start, op.end);
      }
      const rhs = this.atom();
      if (/^(?:_index_)?(?:earliest|latest)$/i.test(lhs.value) && invalidTime(rhs.value)) {
        this.problem("invalidTime", `Invalid relative time modifier: ${rhs.value}`, rhs, { target: rhs.value });
      }
      if (this.search && op.type === T.EQ) {
        const raw = rhs.value;
        const v = rhs.type === T.NUMBER && /^\d+(?:\.\d+)?$/.test(raw) ? Number(raw) :
          rhs.type === T.TRUE ? true : rhs.type === T.FALSE ? false : raw;
        this.cmd.options[lhs.value] = v;
      }
      return makePredicateNode(this.uid(), lhs.value, op.value, this.text(rhs), lhs.start, rhs.end);
    }
    if (this.search) this.cmd.args.push({ value: lhs.value, start: lhs.start, end: lhs.end });
    return makeRawTermNode(this.uid(), this.text(lhs), lhs.start, lhs.end);
  }

  /** Contiguous unquoted atoms include dotted names, numeric globs, paths, IPv4/CIDR, and chained times. */
  private atom(): Token {
    const t = this.take();
    if (t.type === T.STRING || t.type === T.MACRO || t.type === T.SUBSEARCH || t.type === T.COMMA) return t;
    let last = t;
    if (/^(TERM|CASE)$/i.test(t.value) && this.peek()?.type === T.LPAREN) {
      const open = this.take();
      let depth = 1;
      last = open;
      while (this.peek() && depth) {
        last = this.take();
        if (last.type === T.LPAREN) depth++;
        if (last.type === T.RPAREN) depth--;
      }
      if (depth) this.problem("unclosedGroup", "Unclosed search directive", open);
    } else {
      while (this.peek()?.start.offset === last.end.offset) {
        const next = this.peek()!;
        if (comparison(next) || [T.LPAREN, T.RPAREN, T.COMMA, T.STRING, T.SUBSEARCH, T.MACRO].some(k => k === next.type)) break;
        last = this.take();
      }
    }
    return last === t ? t : { ...t, end: last.end, value: this.source.slice(t.start.offset, last.end.offset) };
  }

  private list(lhs: Token): FilterNode {
    const word = this.take();
    const open = this.take();
    if (word.value !== "IN") {
      addWarning(this.result, "BEST011", "Write IN in uppercase for a search list.",
        word.start, word.end, undefined, { reasonId: "search.lowerIn" });
    }
    const values: string[] = [];
    let emptySlot = false;
    let needValue = true;
    let partial = false;
    while (this.peek() && this.peek()?.type !== T.RPAREN) {
      const token = this.peek()!;
      if (token.type === T.COMMA) {
        this.take();
        if (needValue) emptySlot = true;
        needValue = true;
        continue;
      }
      if (!needValue) {
        this.problem("inSeparator", "Invalid IN value list: expected ',' or ')'", token);
      }
      const item = this.atom();
      if (item.type === T.SUBSEARCH) {
        const known = constantReturn(this.byStart.get(item.start.offset));
        if (known === undefined) {
          partial = true;
          addWarning(this.result, "SPL056", "IN list contains dynamic subsearch output; its values are unverified.",
            item.start, item.end, undefined, { reasonId: "search.dynamicList" });
        }
        values.push(known ?? this.text(item));
      } else {
        if (item.type === T.MACRO) partial = true;
        if (item.type === T.LPAREN || comparison(item)) this.problem("inValue", "Expected an IN list value", item);
        values.push(this.text(item));
      }
      needValue = false;
    }
    const close = this.peek()?.type === T.RPAREN ? this.take() : undefined;
    if (!close) this.problem("inUnclosed", "Unclosed IN value list: expected ')'", open);
    else if (!values.length) this.problem("inEmpty", "IN value list cannot be empty", { ...open, end: close.end });
    else if (emptySlot || needValue) {
      addWarning(this.result, "BEST014", "Avoid empty items or a trailing comma in an IN value list.",
        word.start, close.end, undefined, { reasonId: "search.inEmptyItem" });
    }
    const node = makeInListNode(this.uid(), lhs.value, values, lhs.start, close?.end ?? this.cmd.end);
    if (partial) node.partial = true;
    return node;
  }
}

/** The parser owns token boundaries and branch roles. Never re-lex a slice in a projection. */
export function attachSearchPredicate(
  cmd: Command, tokens: Token[], result: ValidationResult, registry: Registry,
): void {
  const name = registry.canonicalCommandName(cmd.name);
  if (name !== "search" && name !== "tstats") return;
  let body = collapseChildren(tokens, cmd);
  if (name === "search") {
    if (registry.canonicalCommandName(body[0]!.value) === "search" && !startsPredicate(body) &&
        body[0]!.type === T.IDENTIFIER) body = body.slice(1);
    cmd.options = Object.create(null);
  } else {
    const where = cmd.clauses.WHERE;
    if (!where) return;
    body = body.filter(t => t.start.offset > where.start.offset && t.end.offset <= where.end.offset);
  }
  if (!body.length) {
    addError(result, "SPL011", `Missing condition in ${cmd.name}`, cmd.start, cmd.end, undefined,
      { reasonId: "search.missingOperand", params: { operator: cmd.name } });
    return;
  }
  cmd.predicate = new SearchParser(body, cmd, result, name === "search").parse();
  if (name === "search" && !Object.keys(cmd.options).length && cmd.args.length > 0 && !hasComparison(cmd.predicate) && !cmd.subsearch &&
      !(result._lexSpl ?? result.spl).slice(0, cmd.start.offset).trimEnd().endsWith("|")) {
    addWarning(result, "SPL050", "Search appears to be plain text without index/sourcetype specification.",
      cmd.start, cmd.end, "Specify an index and sourcetype when known.", { reasonId: "search.plainText" });
  }
}
