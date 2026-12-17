// Role: Parse field comparisons in inputlookup and join, whose WHERE slots are not free-form search.
import type { Clause, Expression } from "../ast.js";
import { ExpressionParser } from "../parser/expressionParser.js";
import { ParseError } from "../parser/parseError.js";
import { TokenCursor } from "../parser/tokenCursor.js";
import { type Token, TokenType as T } from "../tokens.js";

function inspect(predicate: Expression, fields: string[], join: boolean): void {
  if (predicate.kind === "UnaryOp" && predicate.operator === "NOT") {
    inspect(predicate.operand, fields, join);
    return;
  }
  if (predicate.kind === "BinaryOp") {
    const { left, right, operator } = predicate;
    if (operator === "AND" || operator === "OR") {
      inspect(left, fields, join);
      inspect(right, fields, join);
      return;
    }
    if (["=", "!=", "<", ">", "<=", ">="].includes(operator) &&
        left.kind === "FieldRef" && (join ? right.kind === "FieldRef" : right.kind === "Literal")) {
      fields.push(left.name);
      if (right.kind === "FieldRef") fields.push(right.name);
      return;
    }
  }
  throw new ParseError("WHERE requires field comparisons joined by AND, OR or NOT", predicate.start);
}

export function parseDataWhere(head: Token, tokens: Token[], join: boolean): Clause {
  if (!tokens.length) throw new ParseError("Expected a comparison after WHERE", head.end);
  const cursor = new TokenCursor(tokens);
  const normalized: Token[] = [];
  let value = false;
  while (!cursor.atEnd()) {
    if (cursor.match(T.IDENTIFIER) && cursor.current().value.toLowerCase() === "in" && cursor.peek(1).type === T.LPAREN) {
      throw new ParseError("IN is not supported in this WHERE clause", cursor.current().start);
    }
    if (cursor.match(T.EQ, T.NEQ, T.LT, T.GT, T.LTE, T.GTE)) {
      value = true;
      normalized.push(cursor.advance());
      continue;
    }
    if (cursor.match(T.NOT, T.AND, T.OR, T.LPAREN, T.RPAREN)) {
      normalized.push(cursor.advance());
      continue;
    }
    const sign = value && cursor.match(T.MINUS, T.PLUS) ? cursor.advance() : undefined;
    const field = cursor.fieldSlot();
    if (!field) throw new ParseError("Unexpected token in WHERE comparison", cursor.current().start);
    if (!join && value) {
      const bare = sign ? sign.value + field.value : field.value;
      const numeric = field.type === T.NUMBER && Number.isFinite(Number(bare));
      normalized.push({ type: numeric ? T.NUMBER : T.STRING, value: bare, start: sign?.start ?? field.start, end: field.end });
    } else {
      // This grammar has field slots on the left (both sides for join), not dot concatenation.
      normalized.push({ ...field, type: T.STRING, quote: "'" });
    }
    value = false;
  }
  const parser = new ExpressionParser(normalized);
  const condition = parser.parseExpression();
  if (!parser.atEnd()) throw new ParseError("Unsupported operator in WHERE clause", parser.current().start);
  const fields: string[] = [];
  inspect(condition, fields, join);
  return { keyword: "WHERE", fields, condition, start: head.start, end: tokens.at(-1)!.end };
}
