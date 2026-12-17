// Role: Versioned assignments, simultaneous renames, projections and aggregation effects.
import type { Aggregation } from "../ast.js";
import type { Assignment, Expression } from "../parser/expressionTypes.js";
import {
  aggregationName, boolOpt, collectExprFields, formatExpr, parseFieldProjection, parseRenamePairs, stringArgs,
} from "./lineageExtractors.js";
import { inherited, matchPattern, matchedFields, type TransferBuilder } from "./fieldTransferState.js";
import type { FieldValue } from "./fieldTransferTypes.js";

export function projectFields(b: TransferBuilder, spl: string): void {
  const { isExclude, listed } = parseFieldProjection(spl, b.command);
  if (!listed.length) return;
  b.stage.projection = { exclude: isExclude, patterns: listed };
  if (isExclude && b.canonical === "fields") {
    b.restrict(listed);
    for (const f of matchedFields(listed, b.stage.before)) b.drop(f);
    return;
  }
  const wanted = new Set(matchedFields(listed, b.stage.before));
  if (b.canonical === "fields") {
    for (const name of ["_time", "_raw"]) if (b.stage.before.has(name)) wanted.add(name);
  }
  const retained: FieldValue[] = [];
  for (const name of wanted) {
    const value = b.read(name);
    if (!b.isAbsent(value)) retained.push(value);
  }
  const wildcard = listed.some((x) => x.includes("*"));
  b.project(b.stage.knownIn || !wildcard);
  if (wildcard && !b.stage.knownIn) {
    b.partial("open_projection");
    b.restrict([...listed, ...wanted], true);
  }
  for (const value of retained) b.write(value.field, "passthrough", [value], inherited(value));
  if (b.canonical === "table") b.env.shape = "table";
}

export function renameFields(b: TransferBuilder, spl: string): void {
  const entries = parseRenamePairs(spl, b.command);
  const pairs = new Map<string, [string, FieldValue]>();
  for (const [from, to] of entries) {
    if (from.split("*").length !== to.split("*").length) continue;
    if (from.includes("*") && !b.stage.knownIn) b.partial("open_rename");
    for (const oldName of matchedFields([from], b.stage.before)) {
      if (pairs.has(oldName)) continue;
      const value = b.read(oldName);
      if (b.isAbsent(value)) continue;
      const captures = matchPattern(oldName, from)!;
      let cursor = 0;
      const name = to.replace(/\*/g, () => captures[cursor++]!);
      if (name) pairs.set(oldName, [name, value]);
    }
  }
  b.stage.renames = [];
  for (const oldName of pairs.keys()) b.drop(oldName);
  for (const [oldName, [name, value]] of pairs) {
    b.stage.renames.push([oldName, name]);
    b.write(name, "renamed", [value], { ...inherited(value), detail: oldName + " AS " + name });
  }
}

function dynamicName(b: TransferBuilder, assignment: Assignment, refs: Set<string>): string | null {
  const slots = assignment.dynamicFields;
  if (!slots?.length) return assignment.field_name;
  let name = assignment.field_name;
  let known = true;
  for (const key of slots) {
    refs.add(key);
    const current = b.env.fields.get(key);
    if (current?.presence !== "must" || !["number", "string"].includes(typeof current.constant)) known = false;
    else name = name.replaceAll("{" + key + "}", () => String(current.constant));
  }
  return known ? name : null;
}

function evalDetails(expr: Expression, inputs: FieldValue[]): Pick<FieldValue, "constant" | "multivalue" | "presence" | "jsonKind"> {
  if (expr.kind === "Literal") {
    if (expr.type === "macro" || expr.type === "subsearch") return { presence: "unknown" };
    return { constant: expr.value, presence: expr.value === null ? "may" : "must" };
  }
  if (expr.kind === "FieldRef") {
    const bound = inputs.find((v) => v.field === expr.name);
    return bound ? inherited(bound) : { presence: "unknown" };
  }
  if (expr.kind === "FunctionCall") {
    const fn = expr.name.toLowerCase();
    if (fn === "json_object") {
      return expr.args.length % 2 === 0 ? { presence: "must", jsonKind: "object" } : { presence: "unknown" };
    }
    if (fn === "json_array") {
      const values = expr.args.map((a) => evalDetails(a, inputs).constant);
      return { presence: "must", jsonKind: "array", constant: values.includes(undefined) ? undefined : values };
    }
    if (fn === "true" || fn === "false") return { presence: "must", constant: fn === "true" };
    if (/^json_(?:set|delete|append|extend)(?:_exact)?$/.test(fn) && expr.args[0]) {
      const base = evalDetails(expr.args[0], inputs);
      if (base.jsonKind) return { presence: base.presence, jsonKind: base.jsonKind };
    }
    if (fn === "mvappend") {
      const values = expr.args.map((a) => evalDetails(a, inputs).constant);
      const constant = values.includes(undefined) ? undefined : values.flat();
      return { multivalue: true, constant, presence: constant?.length ? "must" : "may" };
    }
    if (["mvfilter", "mvmap", "mvrange", "split", "json_array_to_mv"].includes(fn)) {
      return { multivalue: true, presence: "may" };
    }
    if (fn === "if" && expr.args.length === 3) {
      const a = evalDetails(expr.args[1]!, inputs);
      const c = evalDetails(expr.args[2]!, inputs);
      return {
        presence: a.presence === "must" && c.presence === "must" ? "must" : "may",
        constant: a.constant === c.constant ? a.constant : undefined,
        multivalue: a.multivalue && c.multivalue,
        jsonKind: a.jsonKind === c.jsonKind ? a.jsonKind : undefined,
      };
    }
    if (fn === "case" && expr.args.length >= 2 && expr.args.length % 2 === 0) {
      const fallback = expr.args.at(-2)!;
      const values = expr.args.filter((_, i) => i % 2 === 1).map((a) => evalDetails(a, inputs));
      const total = fallback.kind === "FunctionCall" && fallback.name.toLowerCase() === "true";
      return {
        presence: total && values.every((v) => v.presence === "must") ? "must" : "may",
        jsonKind: values.every((v) => v.jsonKind === values[0]!.jsonKind) ? values[0]!.jsonKind : undefined,
      };
    }
    if (fn === "coalesce") {
      for (const [i, a] of expr.args.entries()) {
        const details = evalDetails(a, inputs);
        if (details.presence === "must") return i === 0 ? details : { presence: "must" };
      }
    }
    return { presence: "may" };
  }
  return { presence: inputs.every((v) => v.presence === "must") ? "must" : "may" };
}

export function evalAssignments(b: TransferBuilder, spl: string): void {
  for (const [assignmentIndex, { value }] of b.command.args.entries()) {
    const candidate = value as Expression | null;
    if (candidate?.kind === "Literal" && candidate.type === "macro") b.opaque("unexpanded_macro");
    if (candidate?.kind !== "Assignment") continue;
    const assignment = value as Assignment;
    const refs = new Set<string>();
    const name = dynamicName(b, assignment, refs);
    collectExprFields(assignment.value, refs, spl);
    const inputs = b.readAll(refs);
    const partialReasons: string[] = [];
    for (const branch of b.stage.branches) {
      const start = branch.stages[0]?.command.start.offset;
      if (start === undefined || start < assignment.start.offset || start >= assignment.end.offset) continue;
      const external = [...branch.final.values()].filter((v) => !v.field.startsWith("_"));
      const result = branch.final.get("search") ?? (external.length === 1 ? external[0] : undefined);
      if (result) inputs.push(result);
      else partialReasons.push(b.partial("unresolved_scalar"));
    }
    if (!name || name.includes("<<")) {
      b.opaque("dynamic_target");
      continue;
    }
    const expr = assignment.value;
    const action = b.env.fields.has(name) ? "modified" : "created";
    const detail = formatExpr(expr, spl);
    if (expr.kind === "Literal" && expr.type === "macro") partialReasons.push(b.partial("unexpanded_macro"));
    b.write(name, action, inputs, {
      ...evalDetails(expr, inputs), assignmentIndex, assignment, detail, partialReasons,
    });
    if (expr.kind === "FunctionCall" && expr.name.toLowerCase() === "null") b.drop(name);
  }
}

function aggregateInputs(aggregation: Aggregation, spl: string): string[] {
  const fields = new Set<string>();
  for (const expr of aggregation.args) collectExprFields(expr, fields, spl);
  if (!fields.size && aggregation.agg_field && (
    aggregation.agg_field !== "*" || !/^(count|c)$/i.test(aggregation.function)
  )) fields.add(aggregation.agg_field);
  return [...fields];
}

export function aggregate(b: TransferBuilder, spl: string): void {
  const { command: cmd, canonical } = b;
  const keep = ["eventstats", "streamstats"].includes(canonical);
  const top = ["top", "rare"].includes(canonical);
  const time = ["timechart", "sitimechart"].includes(canonical);
  const pre = boolOpt(cmd.options.prestats);
  const groups = [
    ...(time ? ["_time"] : []),
    ...(top ? stringArgs(cmd).filter((arg) => !/^\d+$/.test(arg)) : []),
    ...(cmd.clauses.OVER?.fields ?? []), ...(cmd.clauses.BY?.fields ?? []),
  ];
  // All aggs and grouping slots bind against the command input, not each other.
  const groupValues = b.readAll(groups).filter((v) => !b.isAbsent(v));
  const outputs: Array<{ aggregation: Aggregation; name: string; inputs: FieldValue[] }> = [];
  let open = false;
  for (const aggregation of cmd.aggregations) {
    const sources = aggregateInputs(aggregation, spl);
    const name = aggregationName(aggregation);
    const pattern = !aggregation.wrappedEval && sources.length === 1 && sources[0]!.includes("*") ? sources[0] : undefined;
    if (pattern) {
      if (!b.stage.knownIn) open = true;
      for (const field of matchedFields([pattern], b.stage.before)) {
        const segments = matchPattern(field, pattern)!;
        let i = 0;
        const target = name.replace(/\*/g, () => segments[i++] ?? "");
        outputs.push({ aggregation, name: target, inputs: [b.read(field)] });
      }
    } else if (!aggregation.wrappedEval && name.includes("*") && aggregation.agg_field !== "*") {
      open = true;
    } else {
      outputs.push({ aggregation, name, inputs: b.readAll(sources) });
    }
  }
  if (!keep) {
    b.project(!open && !pre);
    b.env.afterAggregation = true;
    b.env.shape = time ? "timeseries" : "table";
    b.stage.cardinality = "reduce";
    b.stage.order = "unknown";
    for (const src of groupValues) b.write(src.field, "grouped", [src], { ...inherited(src), detail: canonical });
  }
  if (top) {
    if (boolOpt(cmd.options.showcount, true)) b.write(String(cmd.options.countfield ?? "count"), "aggregated", groupValues);
    if (boolOpt(cmd.options.showperc, true)) b.write(String(cmd.options.percentfield ?? "percent"), "aggregated", groupValues);
  }
  if (pre) {
    b.partial("prestats");
    return;
  }
  if (open) b.partial("open_aggregation");
  for (const { aggregation, name, inputs } of outputs) {
    const fn = aggregation.function.toLowerCase();
    b.write(name, "aggregated", inputs, {
      aggregation, detail: fn,
      multivalue: ["values", "list"].includes(fn),
      presence: ["count", "c", "dc", "distinct_count"].includes(fn) ? "must" : "may",
    });
  }
}
