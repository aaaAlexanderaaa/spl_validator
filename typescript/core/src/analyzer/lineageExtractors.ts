// Role: Project typed SPL command slots and expression references into reusable field metadata.
import type { Aggregation, Command } from "../ast.js";
import type { Expression } from "../parser/expressionTypes.js";
import type { Registry } from "../registry.js";
import type { StageCategory } from "./lineageTypes.js";
import type { TojsonFields } from "./fieldTransferTypes.js";

export const DEFAULT_EVENT_FIELDS = Object.freeze(["_time", "_raw", "host", "source", "sourcetype", "index", "_indextime"]);

function vocabulary(...items: string[]) {
  return Object.freeze({ has: (item: string) => items.includes(item) });
}

export const ORCHESTRATING_CMDS = vocabulary(
  "append", "appendcols", "appendpipe", "join", "union", "multisearch", "map",
  "foreach", "localop", "redistribute",
);
export const TRANSFORMING_DROP_CMDS = vocabulary(
  "stats", "chart", "timechart", "top", "rare", "sistats", "sichart",
  "sitimechart", "geostats", "tstats", "mstats", "contingency",
);

export function collectExprFields(expr: Expression | null | undefined, out: Set<string>, spl?: string): void {
  if (!expr) return;
  const stack: Expression[] = [expr];
  while (stack.length) {
    const node = stack.pop()!;
    switch (node.kind) {
      case "FieldRef":
        if (node.name && node.name !== "*") out.add(node.name);
        break;
      case "Literal":
        // Older ASTs used Literal for single-quoted references.
        if (node.type === "string" && typeof node.value === "string" && node.value && spl?.[node.start.offset] === "'") {
          out.add(node.value);
        }
        break;
      case "Assignment":
        stack.push(node.value);
        break;
      case "BinaryOp":
        stack.push(node.right, node.left);
        break;
      case "UnaryOp":
        stack.push(node.operand);
        break;
      case "FunctionCall":
        for (let i = node.args.length - 1; i >= 0; i--) stack.push(node.args[i]!);
        break;
    }
  }
}

export function formatExpr(expr: Expression | null | undefined, spl?: string): string {
  if (!expr) return "";
  const parts: string[] = [];
  const stack: Array<Expression | string> = [expr];
  while (stack.length) {
    const node = stack.pop()!;
    if (typeof node === "string") {
      parts.push(node);
      continue;
    }
    switch (node.kind) {
      case "FieldRef":
        parts.push(node.name);
        break;
      case "Literal":
        if (node.type === "string" && spl?.[node.start.offset] === "'") parts.push("'" + String(node.value) + "'");
        else parts.push(node.type === "string" ? JSON.stringify(node.value) : String(node.value));
        break;
      case "UnaryOp":
        stack.push(node.operand, node.operator === "NOT" ? "NOT " : node.operator);
        break;
      case "BinaryOp":
        stack.push(node.right, " " + node.operator + " ", node.left);
        break;
      case "FunctionCall":
        stack.push(")");
        for (let i = node.args.length - 1; i >= 0; i--) {
          stack.push(node.args[i]!);
          if (i) stack.push(", ");
        }
        stack.push(node.name + "(");
        break;
      case "Assignment":
        stack.push(node.value, node.field_name + " = ");
        break;
    }
  }
  return parts.join("");
}

export function commandSlice(spl: string, cmd: Command): string {
  const raw = spl.slice(cmd.start.offset, cmd.end.offset).trim();
  return raw.length > 96 ? raw.slice(0, 93) + "..." : raw || cmd.name;
}

export function classifyStage(canonical: string, registry: Registry): StageCategory {
  if (ORCHESTRATING_CMDS.has(canonical)) return "orchestrating";
  const def = registry.getCommand(canonical);
  if (def?.type === "generating") return "generating";
  if (def?.type === "transforming" || TRANSFORMING_DROP_CMDS.has(canonical)) return "transforming";
  return "streaming";
}

export function stringArgs(cmd: Command): string[] {
  return cmd.args.flatMap(({ value }) => typeof value === "string" && value && value !== "," ? [value] : []);
}

/** Keep the dedup grouping keys distinct from the optional order and count. */
export function orderingSlots(cmd: Command) {
  const args = stringArgs(cmd);
  const count = /^\d+$/.test(args[0] ?? "") ? args.shift() : undefined;
  const split = args.findIndex((a, i) => i > 0 && i + 1 < args.length && a.toLowerCase() === "sortby");
  const fields = (names: string[]) => names.map(f =>
    f.replace(/^[+-]/, "").replace(/^(?:str|num|ip|auto)\((.+)\)$/i, "$1")
  ).filter(f => f && !/^\d+$/.test(f) && !/^desc$/i.test(f));
  const keys = fields(split < 0 ? args : args.slice(0, split));
  const order = split < 0 ? [] : fields(args.slice(split + 1));
  return { count, keys, order, reads: [...new Set([...keys, ...order])] };
}

export function boolOpt(value: unknown, fallback = false): boolean {
  if (value == null) return fallback;
  return /^(?:true|t|1|yes)$/i.test(String(value));
}

export function parseRenamePairs(_spl: string, cmd: Command): Array<[string, string]> {
  if (cmd.renamePairs?.length) return cmd.renamePairs.map((p) => [p.old_name, p.new_name]);
  const args = stringArgs(cmd);
  const pairs: Array<[string, string]> = [];
  for (let i = 0; i + 1 < args.length; i += 2) {
    const from = args[i]!;
    if (args[i + 1]!.toUpperCase() === "AS" && args[i + 2]) i++;
    pairs.push([from, args[i + 1]!]);
  }
  return pairs;
}

export function parseLookupClause(spl: string, cmd: Command) {
  const [table, ...slots] = cmd.args.flatMap((arg) => {
    if (typeof arg.value !== "string" || !arg.value) return [];
    const quote = "quote" in arg ? arg.quote : spl?.[arg.start.offset];
    const quoted = quote === "'" || quote === '"';
    const keyword = !quoted && /^(?:AS|OUTPUT|OUTPUTNEW)$/i.test(arg.value) ? arg.value.toUpperCase() : "";
    return [{ name: arg.value, keyword }];
  });
  const keys: Array<{ lookupCol: string; eventField: string }> = [];
  const outputs: Array<{ lookupCol: string; destField: string }> = [];
  let invalid = !table;
  let outputNew = false;
  let inOutput = false;
  for (let i = 0; i < slots.length; i++) {
    const { name, keyword } = slots[i]!;
    if (keyword === "OUTPUT" || keyword === "OUTPUTNEW") {
      if (inOutput || !keys.length) invalid = true;
      outputNew = keyword === "OUTPUTNEW";
      inOutput = true;
      continue;
    }
    if (keyword === "AS") {
      invalid = true;
      continue;
    }
    let alias = name;
    if (slots[i + 1]?.keyword === "AS") {
      const target = slots[i + 2];
      if (!target || target.keyword) {
        invalid = true;
        continue;
      }
      alias = target.name;
      i += 2;
    }
    if (inOutput) outputs.push({ lookupCol: name, destField: alias });
    else keys.push({ lookupCol: name, eventField: alias });
  }
  invalid ||= !keys.length || (inOutput && !outputs.length);
  return { table: table?.name ?? null, keys, outputs, outputNew, invalid };
}

export function extractRexCaptures(_spl: string, cmd: Command) {
  const sourceField = String(cmd.options.field ?? "_raw");
  const isSed = String(cmd.options.mode ?? "").toLowerCase() === "sed";
  const captures = new Set<string>();
  // Inspect capture declarations as text, never compile/evaluate an SPL regex.
  for (const pattern of isSed ? [] : stringArgs(cmd)) {
    let inClass = false;
    for (let i = 0; i < pattern.length; i++) {
      if (pattern[i] === "\\") { i++; continue; }
      if (pattern[i] === "[") inClass = true;
      if (pattern[i] === "]") inClass = false;
      if (inClass || !pattern.startsWith("(?", i)) continue;
      const match = /^\(\?(?:P?<([a-z_][\w.]*)>|'([a-z_][\w.]*)')/i.exec(pattern.slice(i));
      if (match) captures.add(match[1] ?? match[2]!);
    }
  }
  const offsetField = typeof cmd.options.offset_field === "string" ? cmd.options.offset_field : undefined;
  return { sourceField, captures: [...captures], isSed, offsetField, multivalue: Number(cmd.options.max_match ?? 1) !== 1 };
}

export function parseFieldProjection(_spl: string, cmd: Command) {
  const args = stringArgs(cmd);
  return {
    isExclude: Boolean(args[0]?.startsWith("-")),
    listed: args.map((name) => name.replace(/^[+-]/, "")).filter(Boolean),
  };
}

export function aggregationName(agg: Aggregation): string {
  if (agg.alias) return agg.alias;
  if (agg.wrappedEval) return agg.function + "(eval(" + agg.args.map((a) => formatExpr(a)).join(", ") + "))";
  const field = agg.agg_field ?? agg.args.map((a) => formatExpr(a)).join(", ");
  return field ? agg.function + "(" + field + ")" : agg.function;
}

export function parseTstatsClause(_spl: string, cmd: Command) {
  const outputs = boolOpt(cmd.options.prestats) ? [] : cmd.aggregations.map((agg) => ({
    fn: agg.function, field: agg.agg_field, alias: aggregationName(agg),
  }));
  return { outputs, byFields: [...(cmd.clauses.BY?.fields ?? [])] };
}

export function extractJoinKeys(cmd: Command): string[] {
  const refs = new Set<string>();
  if (cmd.clauses.WHERE?.condition) {
    collectExprFields(cmd.clauses.WHERE.condition, refs);
    const left = String(cmd.options.left ?? "") + ".";
    const right = String(cmd.options.right ?? "") + ".";
    return [...refs].filter((f) => !f.startsWith(right)).map((f) => f.startsWith(left) ? f.slice(left.length) : f);
  }
  return stringArgs(cmd).filter((name) => !name.includes("=") && !name.startsWith("[") && !/^(?:inputlookup|datamodel|savedsearch):/i.test(name));
}

export function parseTojsonClause(_spl: string, cmd: Command): TojsonFields {
  const fields: string[] = [];
  const types: Record<string, string> = Object.create(null);
  for (const token of stringArgs(cmd)) {
    const typed = /^(auto|str|num|bool|json|none)\((.+)\)$/i.exec(token);
    const name = typed ? typed[2]! : token;
    fields.push(name);
    if (typed) types[name] = typed[1]!.toLowerCase();
  }
  return {
    outputField: String(cmd.options.output_field || "_raw"),
    includeInternal: boolOpt(cmd.options.include_internal),
    fields, types,
    defaultType: String(cmd.options.default_type ?? "none").toLowerCase(),
    fillNull: boolOpt(cmd.options.fill_null),
  };
}
