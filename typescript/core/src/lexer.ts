// Role: Tokenize classic SPL without choosing between expression, search or command-field grammar.
import { decodeQuoted, positionIndex, sourceTokens, type SourceToken } from "./fidelity.js";
import { KEYWORDS, type Token, TokenType as T } from "./tokens.js";

const PUNCTUATION: Readonly<Record<string, Token["type"]>> = Object.freeze({
  "|": T.PIPE, ",": T.COMMA, "(": T.LPAREN, ")": T.RPAREN,
  "[": T.LBRACKET, "]": T.RBRACKET, "+": T.PLUS, "-": T.MINUS,
  "*": T.STAR, "/": T.SLASH, "%": T.PERCENT, ".": T.DOT,
  "=": T.EQ, "==": T.EQEQ, "!=": T.NEQ, "!": T.NOT, "<": T.LT,
  "<=": T.LTE, "<>": T.NEQ, ">": T.GT, ">=": T.GTE,
});

export class Lexer {
  constructor(private readonly source: string) {}

  tokenize(): Token[] {
    const text = this.source;
    const at = positionIndex(text);
    const out: Token[] = [];
    // Sticky patterns are per call. A sign on an exponent is consumed only with digits.
    const number = /(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?:[a-z]+(?![a-z]))?(?:@[a-z0-9]+)?/iy;
    // Reuse fidelity boundaries, including escapes outside quotes and dashboard
    // filters embedded in a bare name. A pipe inside either is never a stage.
    const regions = new Map<number, SourceToken>();
    for (const region of sourceTokens(text)) {
      if (!["word", "space", "symbol"].includes(region.kind)) regions.set(region.start, region);
    }
    const placeholder = /<<[A-Za-z_][A-Za-z_0-9]*>>/y;
    const objectStart = /\{\s*(?:"|\})/y;
    const word = /[\p{L}\p{M}\p{N}_:@{}]+/uy;
    const jsonWord = /[A-Za-z]+/y;
    let i = 0;
    let objectDepth = 0;
    const read = (re: RegExp) => {
      re.lastIndex = i;
      if (!re.test(text)) return false;
      i = re.lastIndex;
      return true;
    };
    const readNamePiece = () => {
      if (objectDepth) return read(jsonWord);
      if (read(placeholder) || read(word)) return true;
      const region = regions.get(i);
      if (region?.kind === "dashboard" || region?.kind === "escape") {
        i = region.end;
        return true;
      }
      if (text[i] !== "$") return false;
      i++;
      return true;
    };
    while (i < text.length) {
      const char = text[i]!;
      if (/\s/.test(char)) {
        i++;
        continue;
      }
      const start = i;
      const emit = (type: Token["type"], value = text.slice(start, i), quote?: Token["quote"]) => {
        out.push({ type, value, start: at(start), end: at(i), ...(quote ? { quote } : {}) });
      };
      const region = regions.get(i);
      if (region && region.kind !== "dashboard" && region.kind !== "escape") {
        i = region.end;
        if (!region.closed) emit(T.ERROR);
        else if (region.kind === "macro") emit(T.MACRO, text.slice(start + 1, i - 1).trim());
        else if (char === '"' || char === "'") {
          emit(T.STRING, decodeQuoted(text.slice(start + 1, i - 1), char), char);
        }
        continue;
      }
      // A JSON object starts with a quoted key or is empty. {k} and name{} remain field syntax.
      objectStart.lastIndex = i;
      if (char === "{" && objectStart.test(text)) {
        objectDepth++;
        i++;
        emit(T.LBRACE);
      } else if (objectDepth && (char === "}" || char === ":")) {
        if (char === "}") objectDepth--;
        i++;
        emit(char === "}" ? T.RBRACE : T.COLON);
      } else if (read(number)) {
        // Preserve the entire lexeme. Expression grammar rejects duration suffixes;
        // command/search grammar can distinguish 1h from 1m and rejoin adjacent atoms.
        emit(T.NUMBER);
      } else if (readNamePiece()) {
        // Template placeholders are opaque name segments, including in "pre_<<MATCHSTR>>".
        while (!objectDepth && readNamePiece()) { /* joined */ }
        const raw = text.slice(start, i);
        const key = raw.toLowerCase();
        emit(Object.hasOwn(KEYWORDS, key) ? KEYWORDS[key]! : T.IDENTIFIER);
      } else {
        // A malformed JSON literal cannot change how a later stage is lexed.
        if (char === "|") objectDepth = 0;
        const pair = text.slice(i, i + 2);
        if (pair.length === 2 && Object.hasOwn(PUNCTUATION, pair)) {
          i += 2;
          emit(PUNCTUATION[pair]!);
        } else {
          i += text.codePointAt(i)! > 0xffff ? 2 : 1;
          emit(PUNCTUATION[char] ?? T.ERROR);
        }
      }
    }
    out.push({ type: T.EOF, value: "", start: at(i), end: at(i) });
    return out;
  }
}
