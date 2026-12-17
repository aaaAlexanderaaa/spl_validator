// Role: Interpret quoted field references, scalar values and the narrow JSON literal syntax in SPL1.
import { type Token, TokenType as T } from "../tokens.js";
import type { Expression, FunctionCall, Literal } from "./expressionTypes.js";
import { ParseError } from "./parseError.js";
import type { TokenCursor } from "./tokenCursor.js";

export function isEvalFieldStart(token: Token): boolean {
  return [T.IDENTIFIER, T.LIKE, T.OUTPUT, T.OUTPUTNEW, T.BY, T.AS, T.OVER, T.WHERE]
    .some(type => type === token.type);
}

interface AtomCursor extends TokenCursor {
  parseExpression(): Expression;
  parseFunctionCall(token: Token): FunctionCall;
}

function literal(t: Token, type: string, value: unknown): Literal {
  return { kind: "Literal", type, value, start: t.start, end: t.end };
}

function numberLiteral(token: Token): Literal {
  const number = Number(token.value);
  if (!Number.isFinite(number)) throw new ParseError("Expected a complete number", token.start);
  return literal(token, "number", number);
}

/** Only static JSON (no SPL2 object syntax, evaluation or computed keys).
 *  Normalize to the same constructor nodes the schema engine already consumes. */
function jsonValue(cursor: AtomCursor, depth = 0): Expression {
  const token = cursor.current();
  if (depth > 128) throw new ParseError("JSON literal nesting is too deep", token.start);
  if (token.type === T.STRING && token.quote !== "'") return literal(cursor.advance(), "string", token.value);
  if (token.type === T.NUMBER) return numberLiteral(cursor.advance());
  if (token.type === T.MINUS) {
    cursor.advance();
    const value = cursor.consume(T.NUMBER, "Expected a number after '-'");
    return numberLiteral({ ...value, start: token.start, value: "-" + value.value });
  }
  if (token.type === T.NULL) return literal(cursor.advance(), "null", null);
  if (token.type === T.TRUE || token.type === T.FALSE) {
    return literal(cursor.advance(), "boolean", token.type === T.TRUE);
  }
  if (!cursor.match(T.LBRACE, T.LBRACKET)) throw new ParseError("Expected a JSON value", token.start);

  const object = cursor.advance().type === T.LBRACE;
  const close = object ? T.RBRACE : T.RBRACKET;
  const args: Expression[] = [];
  if (!cursor.match(close)) {
    while (true) {
      if (object) {
        const key = cursor.consume(T.STRING, "Expected a quoted JSON key");
        if (key.quote === "'") throw new ParseError("Expected a double-quoted JSON key", key.start);
        args.push(literal(key, "string", key.value));
        cursor.consume(T.COLON, "Expected ':' after JSON key");
      }
      args.push(jsonValue(cursor, depth + 1));
      if (!cursor.match(T.COMMA)) break;
      cursor.advance();
    }
  }
  const end = cursor.consume(close, "Expected the end of the JSON literal").end;
  return { kind: "FunctionCall", name: object ? "json_object" : "json_array", args, start: token.start, end };
}

export function parseKeyList(cursor: TokenCursor): Literal {
  const start = cursor.advance().start;
  const keys: string[] = [];
  while (true) {
    const key = cursor.consume(T.STRING, "Expected a key in json_delete's key array");
    if (key.quote === "'") throw new ParseError("Expected a double-quoted JSON key", key.start);
    keys.push(key.value);
    if (!cursor.match(T.COMMA)) break;
    cursor.advance();
  }
  const end = cursor.consume(T.RBRACKET, "Expected ']' after key list").end;
  return { kind: "Literal", type: "array", value: keys, start, end };
}

export function parsePrimaryAtom(cursor: AtomCursor): Expression {
  const token = cursor.current();
  if (cursor.match(T.LPAREN)) {
    cursor.advance();
    const expr = cursor.parseExpression();
    const close = cursor.consume(T.RPAREN, "Expected ')' after expression");
    // Scalar subsearch identities are keyed by their exact bracket span.
    if (expr.kind === "Literal" && expr.type === "subsearch") return expr;
    return { ...expr, start: token.start, end: close.end };
  }
  if (cursor.match(T.LBRACE)) return jsonValue(cursor);
  if (cursor.match(T.NUMBER)) return numberLiteral(cursor.advance());
  if (cursor.match(T.STRING)) {
    cursor.advance();
    return token.quote === "'"
      ? { kind: "FieldRef", name: token.value, start: token.start, end: token.end }
      : literal(token, "string", token.value);
  }
  if (cursor.match(T.TRUE, T.FALSE, T.NULL)) {
    if (cursor.peek(1).type === T.LPAREN) return cursor.parseFunctionCall(cursor.advance());
    cursor.advance();
    if (token.type === T.NULL) return literal(token, "null", null);
    return literal(token, "boolean", token.type === T.TRUE);
  }
  if (isEvalFieldStart(token)) {
    cursor.advance();
    if (cursor.match(T.LPAREN)) return cursor.parseFunctionCall(token);
    // No dotted-name folding here: a.b and a . b are concatenations in eval / where.
    return { kind: "FieldRef", name: token.value, start: token.start, end: token.end };
  }
  if (cursor.match(T.MACRO, T.SUBSEARCH)) {
    cursor.advance();
    return literal(token, token.type === T.MACRO ? "macro" : "subsearch", token.value);
  }
  throw new ParseError("Unexpected token: " + token.type, token.start);
}
