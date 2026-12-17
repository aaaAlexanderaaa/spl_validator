// Role: Parse classic eval/where expressions, assignment targets and the field slots inside aggregates.
import type { Aggregation } from "../ast.js";
import { type Token, TokenType as T } from "../tokens.js";
import { isEvalFieldStart, parseKeyList, parsePrimaryAtom } from "./expressionAtoms.js";
import type { Assignment, Expression, FunctionCall } from "./expressionTypes.js";
import { ParseError } from "./parseError.js";
import { TokenCursor, isWord, touching } from "./tokenCursor.js";

// Classic eval/where: comparisons bind inside NOT, then AND, OR, XOR.
// In particular XOR is not OR, nor does it share AND's precedence.
function precedence(t: Token): number {
  switch (t.type) {
    case T.XOR: return 1;
    case T.OR: return 2;
    case T.AND: return 3;
    case T.IDENTIFIER: return t.value.toLowerCase() === "in" ? 4 : 0;
    case T.EQ: case T.EQEQ: case T.NEQ: case T.LT:
    case T.GT: case T.LTE: case T.GTE: case T.LIKE: return 4;
    case T.PLUS: case T.MINUS: case T.DOT: return 5;
    case T.STAR: case T.SLASH: case T.PERCENT: return 6;
    default: return 0;
  }
}

export class ExpressionParser extends TokenCursor {
  private depth = 0;

  parseExpression(): Expression { return this.parseBinary(1); }

  private parseBinary(minimum: number): Expression {
    if (this.depth >= 256) throw new ParseError("Expression nesting is too deep", this.current().start);
    this.depth++;
    try {
      let left: Expression;
      if (this.match(T.NOT, T.PLUS, T.MINUS)) {
        const prefix = this.advance();
        const not = prefix.type === T.NOT;
        const operand = this.parseBinary(not ? 4 : 7);
        left = { kind: "UnaryOp", operator: not ? "NOT" : prefix.value, operand,
          start: prefix.start, end: operand.end };
      } else {
        left = parsePrimaryAtom(this);
      }
      let level: number;
      while ((level = precedence(this.current())) >= minimum) {
        const op = this.advance();
        if (op.type === T.IDENTIFIER) {
          // Infix IN and in(...) share expression arguments. Bare x means a
          // field here, unlike an unquoted value in a search predicate.
          const args: Expression[] = [left];
          let end;
          if (this.match(T.SUBSEARCH)) {
            args.push(parsePrimaryAtom(this));
            end = args[1]!.end;
          } else {
            const items = this.parseFunctionCall(op);
            args.push(...items.args);
            end = items.end;
          }
          left = { kind: "FunctionCall", name: "in", args, start: left.start, end };
        } else {
          const right = this.parseBinary(level + 1);
          left = { kind: "BinaryOp", left, operator: op.value.toUpperCase(), right,
            start: left.start, end: right.end };
        }
      }
      return left;
    } finally {
      this.depth--;
    }
  }

  parseFunctionCall(nameToken: Token): FunctionCall {
    this.consume(T.LPAREN, "Expected '(' after function name");
    const args: Expression[] = [];
    const deletes = nameToken.value.toLowerCase() === "json_delete";
    if (!this.match(T.RPAREN)) {
      while (true) {
        args.push(deletes && args.length && this.match(T.LBRACKET) ? parseKeyList(this) : this.parseExpression());
        if (!this.match(T.COMMA)) break;
        this.advance();
      }
    }
    const end = this.consume(T.RPAREN, "Expected ')' after arguments").end;
    return { kind: "FunctionCall", name: nameToken.value, args, start: nameToken.start, end };
  }

  parseAssignment(): Assignment | null {
    const cursor = this.index;
    const first = this.current();
    const sign = this.match(T.MINUS, T.PLUS) ? this.advance().value : "";
    const name = this.current();
    if (!isEvalFieldStart(name) && name.type !== T.STRING) {
      this.index = cursor;
      return null;
    }
    let field = sign + this.advance().value;
    if (name.type !== T.STRING) {
      while (this.match(T.DOT) && isWord(this.peek(1))) {
        this.advance();
        field += "." + this.advance().value;
      }
    }
    if (!this.match(T.EQ)) {
      this.index = cursor;
      return null;
    }
    this.advance();
    const value = this.parseExpression();
    const dynamicFields = name.type === T.STRING ? [] :
      Array.from(field.matchAll(/\{([^{}]+)\}/g), match => match[1]!);
    return {
      kind: "Assignment", field_name: field, value, start: first.start, end: this.peek(-1).end,
      ...(dynamicFields.length ? { dynamicFields } : {}),
    };
  }

  parseAggregation(): Aggregation | null {
    if (!this.match(T.IDENTIFIER)) return null;
    const fn = this.advance();
    let name = fn.value;
    if (/^(?:perc|p|exactperc|upperperc)\d+$/i.test(name) && this.match(T.NUMBER) &&
        touching(fn, this.current()) && /^\.\d+$/.test(this.current().value)) {
      name += this.advance().value;
    }
    const args: Expression[] = [];
    let wrappedEval = false;
    if (this.match(T.LPAREN)) {
      this.advance();
      if (!this.match(T.RPAREN)) {
        while (true) {
          const first = this.current();
          if (first.value.toLowerCase() === "eval" && first.type === T.IDENTIFIER && this.peek(1).type === T.LPAREN) {
            this.advance();
            this.advance();
            wrappedEval = true;
            args.push(this.parseExpression());
            this.consume(T.RPAREN, "Expected ')' after aggregate eval expression");
          } else if (this.match(T.SUBSEARCH, T.MACRO)) {
            args.push(parsePrimaryAtom(this));
          } else if (isWord(first) && this.peek(1).type === T.LPAREN) {
            args.push(this.parseFunctionCall(this.advance()));
          } else {
            const token = this.fieldSlot();
            if (!token) throw new ParseError("Expected an aggregation argument", first.start);
            if (token.type === T.NUMBER && name.toLowerCase() === "sparkline") {
              args.push({ kind: "Literal", type: "span", value: token.value, start: token.start, end: token.end });
            } else {
              args.push({ kind: "FieldRef", name: token.value, start: token.start, end: token.end });
            }
          }
          if (!this.match(T.COMMA)) break;
          this.advance();
        }
      }
      this.consume(T.RPAREN, "Expected ')' after aggregation");
    }
    let alias: string | null = null;
    if (this.match(T.AS)) {
      this.advance();
      const aliasToken = this.fieldSlot();
      if (!aliasToken) throw new ParseError("Expected a field name after AS", this.current().start);
      alias = aliasToken.value;
      // An alias such as count(x) may refer to the conventional output name.
      if (this.match(T.LPAREN) && touching(aliasToken, this.current())) {
        const open = this.advance();
        let depth = 1;
        alias += open.value;
        while (!this.atCommandBoundary() && depth) {
          const part = this.advance();
          if (part.type === T.LPAREN) depth++;
          if (part.type === T.RPAREN) depth--;
          alias += part.value;
        }
        if (depth) throw new ParseError("Expected ')' after aggregation alias", open.start);
      }
    }
    return {
      function: name, agg_field: firstField(args), args, alias, start: fn.start, end: this.peek(-1).end,
      ...(wrappedEval ? { wrappedEval: true } : {}),
    };
  }
}

function firstField(args: Expression[]): string | null {
  const pending = args.slice().reverse();
  while (pending.length) {
    const e = pending.pop()!;
    if (e.kind === "FieldRef") return e.name;
    if (e.kind === "FunctionCall") for (let i = e.args.length - 1; i >= 0; i--) pending.push(e.args[i]!);
    if (e.kind === "UnaryOp") pending.push(e.operand);
    if (e.kind === "BinaryOp") pending.push(e.right, e.left);
  }
  return null;
}
