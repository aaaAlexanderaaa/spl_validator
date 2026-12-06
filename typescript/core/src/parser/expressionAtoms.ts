// Role: Parse leaf expression atoms (literals, dotted field refs, IN list items, macros, parenthesized sub-expressions).
import { KEYWORDS, type Token, TokenType } from "../tokens.js";
import type { Expression, FunctionCall } from "./expressionTypes.js";
import { ParseError } from "./parseError.js";

const DOTTED_NAME_SEGMENT_TYPES = new Set<TokenType>([TokenType.IDENTIFIER, ...Object.values(KEYWORDS)]);

export function isDottedNameSegment(token: Token): boolean {
  return DOTTED_NAME_SEGMENT_TYPES.has(token.type);
}

export function parseNumericLiteral(value: string): number {
  if (value.includes(".") || value.toLowerCase().includes("e")) return parseFloat(value);
  return parseInt(value, 10);
}

export interface AtomCursor {
  current(): Token;
  peek(offset?: number): Token;
  advance(): Token;
  match(...types: TokenType[]): boolean;
  consume(type: TokenType, errorMsg: string): Token;
  parseExpression(): Expression;
  parseFunctionCall(nameToken: Token): FunctionCall;
}

export function parseInListItem(cursor: AtomCursor): Expression {
  const tok = cursor.current();
  if (tok.type === TokenType.STRING) {
    cursor.advance();
    return { kind: "Literal", value: tok.value, type: "string", start: tok.start, end: tok.end };
  }
  if (tok.type === TokenType.NUMBER) {
    cursor.advance();
    return {
      kind: "Literal",
      value: parseNumericLiteral(tok.value),
      type: "number",
      start: tok.start,
      end: tok.end,
    };
  }
  if (tok.type === TokenType.TRUE || tok.type === TokenType.FALSE) {
    cursor.advance();
    return {
      kind: "Literal",
      value: tok.type === TokenType.TRUE,
      type: "boolean",
      start: tok.start,
      end: tok.end,
    };
  }
  if (tok.type === TokenType.NULL) {
    cursor.advance();
    return { kind: "Literal", value: null, type: "null", start: tok.start, end: tok.end };
  }
  if (tok.type === TokenType.IDENTIFIER || tok.type === TokenType.STAR) {
    const start = tok.start;
    const parts = [cursor.advance().value];
    let end = tok.end;
    while (cursor.match(TokenType.DOT) && isDottedNameSegment(cursor.peek(1))) {
      cursor.advance();
      const partTok = cursor.advance();
      parts.push(partTok.value);
      end = partTok.end;
    }
    return { kind: "Literal", value: parts.join("."), type: "string", start, end };
  }
  throw new ParseError("Expected value in IN (...) list", tok.start);
}

export function parsePrimaryAtom(cursor: AtomCursor): Expression {
  const token = cursor.current();
  if (cursor.match(TokenType.LPAREN)) {
    cursor.advance();
    const expr = cursor.parseExpression();
    cursor.consume(TokenType.RPAREN, "Expected ')' after expression");
    return expr;
  }
  if (cursor.match(TokenType.NUMBER)) {
    cursor.advance();
    return {
      kind: "Literal",
      value: parseNumericLiteral(token.value),
      type: "number",
      start: token.start,
      end: token.end,
    };
  }
  if (cursor.match(TokenType.STRING)) {
    cursor.advance();
    return { kind: "Literal", value: token.value, type: "string", start: token.start, end: token.end };
  }
  if (cursor.match(TokenType.TRUE, TokenType.FALSE, TokenType.NULL)) {
    if (cursor.peek(1).type === TokenType.LPAREN) {
      return cursor.parseFunctionCall(cursor.advance());
    }
    cursor.advance();
    if (token.type === TokenType.NULL) {
      return { kind: "Literal", value: null, type: "null", start: token.start, end: token.end };
    }
    return {
      kind: "Literal",
      value: token.type === TokenType.TRUE,
      type: "boolean",
      start: token.start,
      end: token.end,
    };
  }
  if (cursor.match(TokenType.IDENTIFIER, TokenType.LIKE)) {
    const nameToken = cursor.advance();
    if (cursor.match(TokenType.LPAREN)) {
      return cursor.parseFunctionCall(nameToken);
    }
    const parts = [nameToken.value];
    let endPos = nameToken.end;
    while (cursor.match(TokenType.DOT) && isDottedNameSegment(cursor.peek(1))) {
      cursor.advance();
      const partTok = cursor.advance();
      parts.push(partTok.value);
      endPos = partTok.end;
    }
    return { kind: "FieldRef", name: parts.join("."), start: nameToken.start, end: endPos };
  }
  if (cursor.match(TokenType.STAR)) {
    cursor.advance();
    return { kind: "FieldRef", name: "*", start: token.start, end: token.end };
  }
  if (cursor.match(TokenType.MACRO)) {
    cursor.advance();
    return { kind: "Literal", value: token.value, type: "macro", start: token.start, end: token.end };
  }
  throw new ParseError(`Unexpected token: ${token.type}`, token.start);
}
