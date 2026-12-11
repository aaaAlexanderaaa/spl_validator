// Role: Parse Splunk search (NOT > OR > AND) and where (NOT > AND > OR) boolean logic into Keep/Excluded filter trees.
import type { Pipeline } from "../ast.js";
import { Lexer } from "../lexer.js";
import type { InlineComment } from "../preprocess.js";
import { TokenType } from "../tokens.js";
import type { Position, Token } from "../tokens.js";
import { attachFilterClauseComments, findStageInlineComment } from "./filterTreeComments.js";
import {
  buildFuncFilterNode,
  buildRowPrunerStage,
  combineFilterNodes,
  countFilterLeaves,
  formatTokenSequence,
  makeInListNode,
  makeNotNode,
  makePredicateNode,
  makeRawTermNode,
  makeSubsearchNode,
  makeWhereTruthyNode,
  type FilterNode,
  type FilterNodeKind,
  type FilterStageMode,
  type FilterStageSummary,
} from "./filterTreeTypes.js";

export type { FilterNode, FilterNodeKind, FilterStageMode, FilterStageSummary };

const COMP_OPS = new Set<TokenType>([TokenType.EQ, TokenType.EQEQ, TokenType.NEQ, TokenType.LT, TokenType.LTE, TokenType.GT, TokenType.GTE, TokenType.LIKE]);
const ARITH_OPS = new Set<TokenType>([TokenType.PLUS, TokenType.MINUS, TokenType.STAR, TokenType.SLASH, TokenType.PERCENT, TokenType.DOT]);
const FUNC_NAME_TOKENS = new Set<TokenType>([TokenType.IDENTIFIER, TokenType.LIKE, TokenType.TRUE, TokenType.FALSE]);

const SEARCH_METADATA_SKIP = new Set(["earliest", "latest", "_index_earliest", "_index_latest"]);

class FilterExprParser {
  private pos = 0;
  private seq = 0;
  readonly fields = new Set<string>();

  constructor(
    private readonly tokens: Token[],
    private readonly mode: "search" | "where",
    private readonly prefix: string,
    private readonly baseOffset: number,
    private readonly baseLine = 1,
    private readonly rawSlice = "",
  ) {}

  private formatStringTok(tok: Token): string {
    if (this.mode === "where" && this.rawSlice[tok.start.offset] === "'") {
      this.fields.add(tok.value);
      return `'${tok.value}'`;
    }
    return `"${tok.value}"`;
  }

  private nextId(): string {
    this.seq += 1;
    return `${this.prefix}-n${this.seq}`;
  }

  private cur(): Token | undefined {
    return this.tokens[this.pos];
  }

  private peek(off = 1): Token | undefined {
    return this.tokens[this.pos + off];
  }

  private advance(): Token | undefined {
    const t = this.tokens[this.pos];
    if (t) this.pos += 1;
    return t;
  }

  private atEnd(): boolean {
    const t = this.cur();
    return !t || t.type === TokenType.EOF;
  }

  private absPos(p?: Position): Position | undefined {
    if (!p) return undefined;
    return { line: this.baseLine + p.line - 1, column: p.column, offset: this.baseOffset + p.offset };
  }

  private isParenScalarStart(): boolean {
    if (this.mode !== "where" || this.cur()?.type !== TokenType.LPAREN) return false;
    let depth = 0;
    for (let i = this.pos; i < this.tokens.length; i++) {
      const t = this.tokens[i]!;
      if (t.type === TokenType.LPAREN) depth += 1;
      else if (t.type === TokenType.RPAREN) {
        depth -= 1;
        if (depth === 0) {
          const next = this.tokens[i + 1];
          return Boolean(next && (COMP_OPS.has(next.type) || ARITH_OPS.has(next.type)));
        }
      }
    }
    return false;
  }

  private readWhereScalarTail(parts: string[], startEnd?: Position): { text: string; end?: Position } {
    let end = startEnd;
    let parenDepth = 0;
    while (!this.atEnd()) {
      const c = this.cur()!;
      if (parenDepth === 0) {
        if (
          COMP_OPS.has(c.type) ||
          c.type === TokenType.AND ||
          c.type === TokenType.OR ||
          c.type === TokenType.XOR ||
          c.type === TokenType.NOT ||
          c.type === TokenType.RPAREN ||
          c.type === TokenType.RBRACKET ||
          c.type === TokenType.COMMA
        ) {
          break;
        }
      }
      if (c.type === TokenType.LPAREN) parenDepth += 1;
      else if (c.type === TokenType.RPAREN) parenDepth = Math.max(0, parenDepth - 1);
      if (c.type === TokenType.IDENTIFIER && this.peek()?.type !== TokenType.LPAREN) this.fields.add(c.value);
      this.advance();
      parts.push(c.type === TokenType.STRING ? this.formatStringTok(c) : c.value);
      end = this.absPos(c.end);
    }
    return { text: formatTokenSequence(parts), end };
  }

  parse(): FilterNode | null {
    if (this.atEnd()) return null;
    // Splunk precedence:
    //   search: NOT > OR > AND (OR binds tighter than AND)
    //   where:  NOT > AND > OR (AND binds tighter than OR)
    return this.mode === "search" ? this.parseSearchAnd() : this.parseWhereOr();
  }

  private parseSearchAnd(): FilterNode {
    const items: FilterNode[] = [this.parseSearchOr()];
    while (!this.atEnd()) {
      const t = this.cur()!;
      if (t.type === TokenType.RPAREN || t.type === TokenType.RBRACKET) break;
      if (t.type === TokenType.AND) {
        this.advance();
        if (this.atEnd()) break;
      }
      if (this.cur()?.type === TokenType.OR) break;
      items.push(this.parseSearchOr());
    }
    return this.combine("and", items);
  }

  private parseSearchOr(): FilterNode {
    const items: FilterNode[] = [this.parseNot()];
    while (!this.atEnd() && this.cur()!.type === TokenType.OR) {
      this.advance();
      if (this.atEnd()) break;
      items.push(this.parseNot());
    }
    return this.combine("or", items);
  }

  private parseWhereOr(): FilterNode {
    const items: FilterNode[] = [this.parseWhereAnd()];
    while (!this.atEnd() && (this.cur()!.type === TokenType.OR || this.cur()!.type === TokenType.XOR)) {
      this.advance();
      if (this.atEnd()) break;
      items.push(this.parseWhereAnd());
    }
    return this.combine("or", items);
  }

  private parseWhereAnd(): FilterNode {
    const items: FilterNode[] = [this.parseNot()];
    while (!this.atEnd() && this.cur()!.type === TokenType.AND) {
      this.advance();
      if (this.atEnd()) break;
      items.push(this.parseNot());
    }
    return this.combine("and", items);
  }

  private parseNot(): FilterNode {
    const t = this.cur();
    if (t && t.type === TokenType.NOT) {
      const start = this.absPos(t.start);
      this.advance();
      return makeNotNode(this.nextId(), this.parseNot(), start);
    }
    return this.parsePrimary();
  }

  private parsePrimary(): FilterNode {
    const t = this.cur();
    if (!t || t.type === TokenType.EOF) return this.makeRaw("(empty)");

    if (t.type === TokenType.LPAREN) {
      if (this.isParenScalarStart()) {
        const start = this.absPos(t.start);
        const lhs = this.readWhereScalarTail([], start);
        if (this.cur() && COMP_OPS.has(this.cur()!.type)) {
          const opTok = this.advance()!;
          const rhs = this.readValueExpr();
          return makePredicateNode(this.nextId(), lhs.text, opTok.value, rhs.text, start, rhs.end ?? lhs.end);
        }
        return makeWhereTruthyNode(this.nextId(), lhs.text, start, lhs.end);
      }
      this.advance();
      const inner = this.mode === "search" ? this.parseSearchAnd() : this.parseWhereOr();
      if (this.cur()?.type === TokenType.RPAREN) this.advance();
      return inner;
    }

    if (t.type === TokenType.LBRACKET) {
      const start = this.absPos(t.start);
      this.advance();
      let depth = 1;
      const parts: string[] = [];
      let end = start;
      while (!this.atEnd() && depth > 0) {
        const cur = this.advance()!;
        end = this.absPos(cur.end);
        if (cur.type === TokenType.LBRACKET) depth += 1;
        else if (cur.type === TokenType.RBRACKET) {
          depth -= 1;
          if (depth === 0) break;
        }
        parts.push(cur.value);
      }
      return makeSubsearchNode(this.nextId(), parts.join(" "), start, end);
    }

    // Function call (`isnotnull(x)`, `match(x, "...")`, `in(x, 1, 2)`, `len(x) > 10`, `true()`)
    if (FUNC_NAME_TOKENS.has(t.type) && this.peek()?.type === TokenType.LPAREN) {
      const fnTok = this.advance()!;
      const start = this.absPos(fnTok.start);
      this.advance(); // (
      const args = this.readBalancedArgs();
      let end = this.absPos(this.tokens[Math.max(0, this.pos - 1)]?.end);
      const fnLower = fnTok.value.toLowerCase();
      this.collectIdentifiersFromArgs(args);
      let lhsText = `${fnTok.value}(${args.join(", ")})`;

      if (this.mode === "where" && this.cur() && ARITH_OPS.has(this.cur()!.type)) {
        const ext = this.readWhereScalarTail([lhsText], end);
        lhsText = ext.text;
        end = ext.end;
      }
      if (this.cur() && COMP_OPS.has(this.cur()!.type)) {
        const opTok = this.advance()!;
        const rhs = this.readValueExpr();
        return makePredicateNode(this.nextId(), lhsText, opTok.value, rhs.text, start, rhs.end ?? end);
      }
      if (fnLower === "in" && args.length >= 2) {
        return makeInListNode(this.nextId(), args[0]!, args.slice(1), start, end);
      }
      return this.buildFuncNode(fnTok.value, args, start, end);
    }

    // Read full (possibly dotted) field name or term first, then inspect IN / NOT IN / comparison ops
    const lhs = this.readFieldOrTerm();
    let lhsText = lhs.text;
    let lhsEnd = lhs.end;
    let lhsIsField = lhs.isField;

    // `field IN (a, b, c)` and `field NOT IN (a, b, c)` (supports dotted names like `columns.http.url IN (...)`)
    if (
      this.cur()?.type === TokenType.IDENTIFIER &&
      this.cur()?.value.toUpperCase() === "IN" &&
      this.peek()?.type === TokenType.LPAREN
    ) {
      this.advance(); // IN
      this.advance(); // (
      const vals = this.readBalancedArgs();
      const end = this.absPos(this.tokens[Math.max(0, this.pos - 1)]?.end);
      this.fields.add(lhsText);
      return makeInListNode(this.nextId(), lhsText, vals, lhs.start, end);
    }
    if (
      this.cur()?.type === TokenType.NOT &&
      this.peek()?.type === TokenType.IDENTIFIER &&
      this.peek()?.value.toUpperCase() === "IN" &&
      this.peek(2)?.type === TokenType.LPAREN
    ) {
      const notStart = this.absPos(this.cur()!.start);
      this.advance(); // NOT
      this.advance(); // IN
      this.advance(); // (
      const vals = this.readBalancedArgs();
      const end = this.absPos(this.tokens[Math.max(0, this.pos - 1)]?.end);
      this.fields.add(lhsText);
      return makeNotNode(this.nextId(), makeInListNode(this.nextId(), lhsText, vals, lhs.start, end), notStart);
    }

    if (this.mode === "where" && this.cur() && ARITH_OPS.has(this.cur()!.type)) {
      if (lhsIsField) this.fields.add(lhsText);
      const ext = this.readWhereScalarTail([lhsText], lhsEnd);
      lhsText = ext.text;
      lhsEnd = ext.end;
      lhsIsField = false;
    }
    if (this.cur() && COMP_OPS.has(this.cur()!.type)) {
      const opTok = this.advance()!;
      const rhs = this.readValueExpr();
      if (lhsIsField && !SEARCH_METADATA_SKIP.has(lhsText.toLowerCase())) {
        this.fields.add(lhsText);
      }
      return makePredicateNode(this.nextId(), lhsText, opTok.value, rhs.text, lhs.start, rhs.end ?? lhsEnd);
    }

    if (this.mode === "where") {
      if (lhsIsField) this.fields.add(lhsText);
      return makeWhereTruthyNode(this.nextId(), lhsText, lhs.start, lhsEnd);
    }
    return makeRawTermNode(this.nextId(), lhsText, lhs.start, lhsEnd);
  }

  private readFieldOrTerm(): { text: string; isField: boolean; start?: Position; end?: Position } {
    const first = this.advance()!;
    const start = this.absPos(first.start);
    let text = first.type === TokenType.STRING ? this.formatStringTok(first) : first.value;
    let end = this.absPos(first.end);
    const isField = first.type === TokenType.IDENTIFIER || (first.type === TokenType.STRING && this.mode === "where" && this.rawSlice[first.start.offset] === "'");
    while (
      this.cur()?.type === TokenType.DOT &&
      (this.peek()?.type === TokenType.IDENTIFIER || this.peek()?.type === TokenType.STAR)
    ) {
      this.advance();
      const seg = this.advance()!;
      text += `.${seg.value}`;
      end = this.absPos(seg.end);
    }
    return { text, isField, start, end };
  }

  private readValueExpr(): { text: string; end?: Position } {
    if (this.mode === "where") return this.readWhereScalarTail([], undefined);
    const parts: string[] = [];
    let end: Position | undefined;
    if (this.cur()?.type === TokenType.MINUS || this.cur()?.type === TokenType.PLUS) {
      const sign = this.advance()!;
      parts.push(sign.value);
      end = this.absPos(sign.end);
    }
    const t = this.cur();
    if (!t || t.type === TokenType.EOF) return { text: "", end };
    if (t.type === TokenType.STRING) {
      this.advance();
      return { text: `${parts.join("")}"${t.value}"`, end: this.absPos(t.end) };
    }
    if (FUNC_NAME_TOKENS.has(t.type) && this.peek()?.type === TokenType.LPAREN) {
      const fn = this.advance()!;
      this.advance();
      const args = this.readBalancedArgs();
      return {
        text: `${parts.join("")}${fn.value}(${args.join(", ")})`,
        end: this.absPos(this.tokens[Math.max(0, this.pos - 1)]?.end),
      };
    }
    while (!this.atEnd()) {
      const c = this.cur()!;
      if (
        c.type === TokenType.AND ||
        c.type === TokenType.OR ||
        c.type === TokenType.NOT ||
        c.type === TokenType.RPAREN ||
        c.type === TokenType.RBRACKET ||
        c.type === TokenType.COMMA
      ) {
        break;
      }
      if (parts.length > 0 && c.start.offset > (this.tokens[this.pos - 1]?.end.offset ?? 0)) break;
      this.advance();
      parts.push(c.type === TokenType.STRING ? this.formatStringTok(c) : c.value);
      end = this.absPos(c.end);
    }
    return { text: parts.join(""), end };
  }

  private readBalancedArgs(): string[] {
    const args: string[] = [];
    let curParts: string[] = [];
    let depth = 1;
    while (!this.atEnd() && depth > 0) {
      const t = this.advance()!;
      if (t.type === TokenType.LPAREN) {
        depth += 1;
        curParts.push("(");
      } else if (t.type === TokenType.RPAREN) {
        depth -= 1;
        if (depth === 0) break;
        curParts.push(")");
      } else if (t.type === TokenType.COMMA && depth === 1) {
        if (curParts.length) args.push(formatTokenSequence(curParts));
        curParts = [];
      } else {
        curParts.push(t.type === TokenType.STRING ? this.formatStringTok(t) : t.value);
      }
    }
    if (curParts.length) args.push(formatTokenSequence(curParts));
    return args;
  }

  private collectIdentifiersFromArgs(args: string[]): void {
    for (const arg of args) {
      if (!arg.startsWith('"') && !arg.startsWith("'") && /^[A-Za-z_][A-Za-z0-9_.]*$/.test(arg)) {
        this.fields.add(arg);
      }
    }
  }

  private buildFuncNode(name: string, args: string[], start?: Position, end?: Position): FilterNode {
    return buildFuncFilterNode(this.nextId(), name, args, start, end);
  }

  private combine(kind: "and" | "or", items: FilterNode[]): FilterNode {
    return items.length === 1 ? items[0]! : combineFilterNodes(this.nextId(), kind, items);
  }

  private makeRaw(text: string): FilterNode {
    return makeRawTermNode(this.nextId(), text);
  }
}

export function analyzeFilters(
  pipeline: Pipeline,
  workingSpl: string,
  inlineComments: readonly InlineComment[] = [],
): FilterStageSummary[] {
  const summaries: FilterStageSummary[] = [];

  for (let i = 0; i < pipeline.commands.length; i++) {
    const cmd = pipeline.commands[i]!;
    const cname = cmd.name.toLowerCase();
    const slice = workingSpl.slice(cmd.start.offset, Math.max(cmd.start.offset, cmd.end.offset));
    const prevCmdEnd = i > 0 ? pipeline.commands[i - 1]!.end.offset : 0;
    const stageComment = findStageInlineComment(inlineComments, prevCmdEnd, cmd.start.offset);

    if (cname === "regex" || cname === "dedup" || cname === "head" || cname === "tail") {
      const pruner = buildRowPrunerStage(i, cmd, slice);
      if (stageComment) pruner.comment = stageComment;
      summaries.push(pruner);
      continue;
    }
    if (cname !== "search" && cname !== "where") continue;

    const mode: "search" | "where" = cname === "where" ? "where" : "search";
    const toks = new Lexer(slice).tokenize().filter((t) => t.type !== TokenType.EOF);
    const bodyToks = toks[0]?.value.toLowerCase() === cname ? toks.slice(1) : toks;
    if (!bodyToks.length) continue;

    const parser = new FilterExprParser(bodyToks, mode, `f${i}`, cmd.start.offset, cmd.start.line, slice);
    const root = parser.parse();
    if (!root) continue;
    attachFilterClauseComments(root, cmd.start.offset, inlineComments);

    summaries.push({
      stageIndex: i,
      command: cmd.name,
      mode,
      ...(stageComment ? { comment: stageComment } : {}),
      precedenceNoteZh:
        mode === "search"
          ? "search 布尔优先级：NOT > OR > AND（空格默认是 AND，注意 OR 比 AND 更紧）"
          : "where 布尔优先级：NOT > AND > OR（标准 eval 表达式优先级）",
      precedenceNoteEn:
        mode === "search"
          ? "search boolean precedence: NOT > OR > AND (OR binds tighter than AND)"
          : "where boolean precedence: NOT > AND > OR (standard eval precedence)",
      conditionCount: countFilterLeaves(root),
      fieldsReferenced: [...parser.fields].sort(),
      keepSummaryZh: root.labelZh,
      keepSummaryEn: root.labelEn,
      dropSummaryZh: root.excludedZh,
      dropSummaryEn: root.excludedEn,
      root,
      start: cmd.start,
      end: cmd.end,
    });
  }

  return summaries;
}
