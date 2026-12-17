// Role: Source-aware token traversal; coalesce names and globs only in command field slots.
import { KEYWORDS, type Token, TokenType as T, pos } from "../tokens.js";
import { ParseError } from "./parseError.js";

export function isWord(t: Token): boolean {
  return t.type === T.IDENTIFIER || KEYWORDS[t.value.toLowerCase()] === t.type;
}

export function isField(t: Token): boolean {
  return isWord(t) || t.type === T.STAR || t.type === T.STRING || t.type === T.MACRO || t.type === T.NUMBER;
}

export function touching(a: Token, b: Token): boolean {
  return a.end.offset === b.start.offset;
}

export class TokenCursor {
  protected index = 0;
  private readonly eof: Token;
  readonly optionSpans: Record<string, Pick<Token, "start" | "end">> = Object.create(null);

  constructor(protected readonly tokens: Token[]) {
    const location = tokens.at(-1)?.end ?? pos(1, 1, 0);
    this.eof = { type: T.EOF, value: "", start: location, end: location };
  }

  current(): Token { return this.tokens[this.index] ?? this.eof; }
  peek(offset = 0): Token { return this.tokens[this.index + offset] ?? this.eof; }
  match(...types: Token["type"][]): boolean { return types.includes(this.current().type); }
  atEnd(): boolean { return this.match(T.EOF); }
  atCommandBoundary(): boolean { return this.match(T.EOF, T.PIPE); }

  advance(): Token {
    const t = this.current();
    if (t.type !== T.EOF) this.index++;
    return t;
  }

  consume(type: Token["type"], errorMsg: string): Token {
    if (this.current().type !== type) throw new ParseError(errorMsg, this.current().start);
    return this.advance();
  }

  getRemainingTokens(): Token[] {
    const start = this.index;
    while (!this.atCommandBoundary()) this.advance();
    return this.tokens.slice(start, this.index);
  }

  /** Quoted fields are atomic. Unquoted field names can have dots, patterns or a file suffix. */
  fieldSlot(): Token | undefined {
    const start = this.index;
    const first = this.current();
    if (!isField(first)) return undefined;
    this.advance();
    if (first.type === T.STRING || first.type === T.MACRO) return first;
    let end = first;
    while (touching(end, this.current())) {
      const t = this.current();
      if (t.type !== T.DOT && t.type !== T.STAR && t.type !== T.MINUS &&
          t.type !== T.NUMBER && !isWord(t)) break;
      end = this.advance();
    }
    if (first === end) return first;
    const value = this.tokens.slice(start, this.index).map(t => t.value).join("");
    return { type: T.IDENTIFIER, value, start: first.start, end: end.end };
  }

  /** For keys in generic option positions, including keyword names such as output=. */
  optionAhead(): boolean {
    if (!isWord(this.current())) return false;
    let n = 1;
    while (this.peek(n).type === T.DOT && isWord(this.peek(n + 1))) n += 2;
    return this.peek(n).type === T.EQ;
  }

  readOption(options: Record<string, unknown>, preserveKey = false): boolean {
    if (!this.optionAhead()) return false;
    const key = this.fieldSlot()!;
    this.consume(T.EQ, "Expected '=' after option name");
    const first = this.current();
    if (this.atCommandBoundary() || this.match(T.COMMA)) {
      throw new ParseError("Missing value for option '" + key.value + "'", first.start);
    }
    const start = this.index;
    let last = this.advance();
    if (last.type !== T.STRING) {
      let depth = last.type === T.LPAREN ? 1 : 0;
      while (!this.atCommandBoundary()) {
        if (!depth && (this.match(T.COMMA, T.RPAREN) || !touching(last, this.current()))) break;
        last = this.advance();
        if (last.type === T.LPAREN) depth++;
        if (last.type === T.RPAREN) depth--;
      }
      if (depth) throw new ParseError("Expected ')' in option value", last.end);
    }
    const raw = this.tokens.slice(start, this.index).map(t => t.value).join("");
    const keyName = preserveKey ? key.value : key.value.toLowerCase();
    let value: string | number | boolean = raw;
    if (first.type === T.TRUE || first.type === T.FALSE) value = first.type === T.TRUE;
    else if (first.type !== T.STRING && /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) {
      const numeric = Number(raw);
      if (Number.isFinite(numeric)) value = numeric;
    }
    this.optionSpans[keyName] = { start: key.start, end: last.end };
    Object.defineProperty(options, keyName, { value, enumerable: true, configurable: true, writable: true });
    return true;
  }
}
