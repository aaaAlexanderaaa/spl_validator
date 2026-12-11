// Role: CodeMirror 6 SPL syntax highlighter backed by @spl-validator/core command & function registries with daylight colors.
import { StreamLanguage, HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import type { StringStream } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { DEFAULT_REGISTRY } from "@spl-validator/core";

const KEYWORDS = new Set([
  "and",
  "or",
  "not",
  "as",
  "by",
  "over",
  "in",
  "output",
  "outputnew",
  "where",
  "from",
  "like",
  "true",
  "false",
  "groupby",
  "span",
  "limit",
]);

interface SplStreamState {
  expectCommand: boolean;
  inFenceComment: boolean;
}

const splStreamParser = StreamLanguage.define<SplStreamState>({
  name: "spl",
  startState(): SplStreamState {
    return { expectCommand: true, inFenceComment: false };
  },
  token(stream: StringStream, state: SplStreamState): string | null {
    // Triple-backtick SPL comment block ```...```
    if (state.inFenceComment) {
      while (!stream.eol()) {
        if (stream.match("```")) {
          state.inFenceComment = false;
          break;
        }
        stream.next();
      }
      return "comment";
    }

    if (stream.eatSpace()) return null;

    if (stream.match("```")) {
      state.inFenceComment = true;
      while (!stream.eol()) {
        if (stream.match("```")) {
          state.inFenceComment = false;
          break;
        }
        stream.next();
      }
      return "comment";
    }

    // Pipeline separator resets command expectation
    if (stream.eat("|")) {
      state.expectCommand = true;
      return "punctuation";
    }

    // Subsearch brackets also start a command context
    if (stream.eat("[")) {
      state.expectCommand = true;
      return "squareBracket";
    }
    if (stream.eat("]")) {
      state.expectCommand = false;
      return "squareBracket";
    }
    if (stream.eat("(") || stream.eat(")")) return "paren";
    if (stream.eat(",")) return "separator";

    // Backtick macro call `macro_name(arg)`
    if (stream.eat("`")) {
      while (!stream.eol() && stream.peek() !== "`") stream.next();
      stream.eat("`");
      // First-position macro often expands into a generating search; subsequent tokens are args
      state.expectCommand = false;
      return "meta";
    }

    // Dashboard token $token$, $host|s$, $global_time.earliest$
    if (stream.match(/^\$[A-Za-z0-9_.:|-]+\$/)) {
      state.expectCommand = false;
      return "special(variableName)";
    }

    // Double-quoted string literal
    if (stream.eat('"')) {
      while (!stream.eol()) {
        const ch = stream.next();
        if (ch === "\\") {
          stream.next();
        } else if (ch === '"') {
          break;
        }
      }
      state.expectCommand = false;
      return "string";
    }

    // Single-quoted field name in eval/where ('identity.arn')
    if (stream.eat("'")) {
      while (!stream.eol()) {
        const ch = stream.next();
        if (ch === "\\") {
          stream.next();
        } else if (ch === "'") {
          break;
        }
      }
      state.expectCommand = false;
      return "attributeName";
    }

    // Operators
    if (stream.match(/^(?:==|!=|<>|<=|>=|[=<>!+\-*/%.])/)) {
      state.expectCommand = false;
      return "operator";
    }

    // Numbers & Splunk relative time literals (-24h@h, 15m, 1000)
    if (stream.match(/^\d+(?:\.\d+)?(?:(?:sec|min|hr|day|week|mon|year|[smhdwy])(?:@[A-Za-z0-9]+)?)?\b/i)) {
      state.expectCommand = false;
      return "number";
    }

    // Identifiers, commands, functions, keywords
    if (stream.match(/^[A-Za-z_@][A-Za-z0-9_.:*@{}-]*/)) {
      const word = stream.current();
      const lower = word.toLowerCase();

      // Check command position
      if (state.expectCommand) {
        state.expectCommand = false;
        const cmd = DEFAULT_REGISTRY.getCommand(lower);
        if (cmd) {
          if (cmd.type === "generating") return "className";
          if (cmd.type === "transforming") return "typeName";
          return "keyword";
        }
        // Implicit search field=value at start of query
        if (stream.peek() === "=") return "propertyName";
        return "variableName";
      }

      // Function call `fn(`
      if (stream.peek() === "(" && DEFAULT_REGISTRY.isKnownFunction(lower)) {
        return "function(variableName)";
      }

      // Boolean & SPL clause keywords
      if (KEYWORDS.has(lower)) {
        return "operatorKeyword";
      }

      // Option / field assignment LHS (`field=`)
      if (stream.peek() === "=") {
        return "propertyName";
      }

      return "variableName";
    }

    stream.next();
    return null;
  },
});

const splDaylightHighlight = HighlightStyle.define([
  { tag: t.className, color: "#3e63dd", fontWeight: "600" }, // generating commands (Radix Indigo)
  { tag: t.keyword, color: "#0f766e", fontWeight: "600" }, // streaming / filtering commands (Teal)
  { tag: t.typeName, color: "#b45309", fontWeight: "600" }, // transforming commands (Amber)
  { tag: t.operatorKeyword, color: "#6d28d9", fontWeight: "600" }, // AND / OR / NOT / AS / BY / IN
  { tag: t.function(t.variableName), color: "#1d4ed8", fontWeight: "500" }, // eval/stats functions
  { tag: t.meta, color: "#005bb5", backgroundColor: "rgba(0, 113, 227, 0.09)", borderRadius: "4px", fontWeight: "500" }, // `macros`
  { tag: t.special(t.variableName), color: "#9d174d", backgroundColor: "rgba(157, 23, 77, 0.08)", borderRadius: "4px", fontWeight: "500" }, // $tokens$
  { tag: t.string, color: "#15803d" }, // "strings"
  { tag: t.attributeName, color: "#0369a1" }, // 'dotted.field'
  { tag: t.propertyName, color: "#334155", fontWeight: "500" }, // field= / option=
  { tag: t.variableName, color: "#0f172a" }, // identifiers
  { tag: t.number, color: "#c2410c" }, // numbers & time spans
  { tag: t.operator, color: "#64748b" }, // = == != + -
  { tag: t.punctuation, color: "#4f46e5", fontWeight: "700" }, // | pipe
  { tag: [t.paren, t.squareBracket, t.separator], color: "#64748b" },
  { tag: t.comment, color: "#94a3b8", fontStyle: "italic" },
]);

export function splSyntaxExtension() {
  return [splStreamParser, syntaxHighlighting(splDaylightHighlight)];
}
