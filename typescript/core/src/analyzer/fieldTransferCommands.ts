// Role: Typed field effects for data sources, filters, extractions and streaming commands.
import { getLookupSchema, parseCsvHeader, type ProjectContext } from "../context.js";
import type { Expression } from "../parser/expressionTypes.js";
import { predicateFields } from "./filterTreeTypes.js";
import {
  boolOpt, collectExprFields, DEFAULT_EVENT_FIELDS, extractRexCaptures,
  parseLookupClause, parseTojsonClause, stringArgs, orderingSlots,
} from "./lineageExtractors.js";
import { matchedFields, type TransferBuilder } from "./fieldTransferState.js";
import type { FieldValue } from "./fieldTransferTypes.js";

export function searchFields(b: TransferBuilder, context?: ProjectContext): void {
  const fields = predicateFields(b.command.predicate);
  const first = b.index === 0 && !b.env.inheritedInput;
  if (first && ["search", "metasearch"].includes(b.canonical)) {
    b.env.closed = context?.schemaFields !== undefined;
    for (const field of new Set([...DEFAULT_EVENT_FIELDS, ...(context?.schemaFields ?? [])])) {
      b.write(field, "source", [], { detail: "index event", presence: field.startsWith("_") ? "must" : "may" });
    }
    if (!b.env.closed) {
      for (const field of fields) {
        if (!b.env.fields.has(field) && !field.includes("*")) b.write(field, "source", [], { presence: "may" });
      }
    }
  } else if (b.canonical === "search") {
    b.stage.category = "streaming";
    b.stage.cardinality = "reduce";
  }
  b.readAll(fields);
  const children = b.command.subsearches ?? (b.command.subsearch ? [b.command.subsearch] : []);
  for (const [i, branch] of b.stage.branches.entries()) {
    if (children[i]?.role !== "predicate") continue;
    const tail = branch.stages.at(-1);
    if (!tail) continue;
    if (tail.canonical === "return") {
      const aliases = Object.keys(tail.command.options).filter((f) => f !== "count");
      b.readAll([...aliases, ...stringArgs(tail.command).filter((f) => !f.startsWith("$") && !/^\d+$/.test(f))]);
    } else {
      const output = tail.canonical === "format" ? tail.before : tail.after;
      b.readAll([...output.keys()].filter((f) => !f.startsWith("_") && !["search", "query"].includes(f)));
    }
  }
}

export function makeResults(b: TransferBuilder): void {
  const opts = b.command.options;
  b.env.closed = true;
  const format = String(opts.format ?? "").toLowerCase();
  const data = String(opts.data ?? "");
  if (!format) {
    const annotated = ["_raw", "host", "source", "sourcetype", "splunk_server", "splunk_server_group"];
    b.write("_time", "created");
    if (boolOpt(opts.annotate)) for (const field of annotated) b.write(field, "created", [], { presence: "may" });
    return;
  }

  if (format === "csv" && data) {
    const [header, ...rows] = data.trim().split(/\r?\n/);
    const fields = parseCsvHeader(header!, "inline").fields;
    const values = rows.length === 1 && !rows[0]!.includes('"') ? rows[0]!.split(",") : [];
    fields.forEach((name, i) => b.write(name, "created", [], { constant: values[i] }));
    return;
  }
  if (format === "json" && data) {
    let decoded: unknown;
    try { decoded = JSON.parse(data); } catch { decoded = undefined; }
    const rows = Array.isArray(decoded) ? decoded : [decoded];
    if (rows.every((r) => r && typeof r === "object" && !Array.isArray(r))) {
      const columns = new Map<string, unknown[]>();
      for (const row of rows) {
        for (const [key, value] of Object.entries(row)) {
          const column = columns.get(key) ?? [];
          column.push(value);
          columns.set(key, column);
        }
      }
      for (const [name, values] of columns) {
        const present = values.length === rows.length && !values.includes(null);
        const constant = present && values.every((v) => v === values[0]) ? values[0] : undefined;
        const jsonKind = constant && typeof constant === "object" ? Array.isArray(constant) ? "array" : "object" : undefined;
        const inlineValues = rows.length > 1 && values.some((v) => v !== null && typeof v === "object") ? values : undefined;
        b.write(name, "created", [], { constant, jsonKind, inlineValues, presence: present ? "must" : "may" });
      }
      return;
    }
  }
  b.opaque("inline_data_unknown");
}

export function lookupFields(b: TransferBuilder, spl: string, context?: ProjectContext): void {
  const parsed = parseLookupClause(spl, b.command);
  const table = parsed.table;
  const schema = table ? getLookupSchema(context, table) : undefined;
  if (b.canonical !== "lookup") {
    const append = boolOpt(b.command.options.append) && b.index > 0;
    if (!append) b.project(Boolean(schema?.fields));
    if (!schema?.fields) {
      b.env.closed = false;
      b.partial("lookup_header_unknown");
      return;
    }
    for (const field of schema.fields) {
      const current = b.env.fields.get(field);
      b.write(field, "source", current ? [current] : [], {
        external: "lookup:" + schema.name, presence: append ? "may" : "must",
      });
    }
    b.readAll(b.command.clauses.WHERE?.fields ?? []);
    if (append) {
      b.stage.cardinality = "expand";
      for (const [field, value] of b.stage.before) {
        if (!schema.fields.includes(field)) b.write(field, "passthrough", [value], { presence: "may" });
      }
    }
    return;
  }
  const inputs = b.readAll(parsed.keys.map((item) => item.eventField));
  if (parsed.invalid) {
    b.partial("invalid_lookup");
    return;
  }
  const keyColumns = new Set(parsed.keys.map((item) => item.lookupCol.toLowerCase()));
  const outputs = parsed.outputs.length ? parsed.outputs : (schema?.fields ?? [])
    .filter((name) => !keyColumns.has(name.toLowerCase()))
    .map((name) => ({ lookupCol: name, destField: name }));
  if (!parsed.outputs.length && !schema?.fields) {
    b.opaque("lookup_header_unknown");
    return;
  }
  for (const { lookupCol, destField } of outputs) {
    const current = b.stage.before.get(destField);
    if (parsed.outputNew && current?.presence === "must") continue;
    const values = parsed.outputNew && current ? [...inputs, current] : inputs;
    b.write(destField, "enriched", values, {
      presence: "may", lookup: { outputNew: parsed.outputNew }, external: "lookup:" + table + "." + lookupCol,
    });
  }
}

function tojson(b: TransferBuilder, spl: string): void {
  const spec = parseTojsonClause(spl, b.command);
  const fields = spec.fields.length ? spec.fields : ["*"];
  const selected = new Set<string>();
  const types: Record<string, string> = Object.create(null);
  const specificity = new Map<string, number>();
  const unknown = !b.stage.knownIn && fields.some((p) => p.includes("*"));
  for (const pattern of fields) {
    for (const name of matchedFields([pattern], b.stage.before)) {
      if (!spec.includeInternal && name.startsWith("_")) continue;
      selected.add(name);
      const rank = pattern === name ? Infinity : pattern.replace(/\*/g, "").length;
      if (spec.types[pattern] && rank > (specificity.get(name) ?? -1)) {
        types[name] = spec.types[pattern]!;
        specificity.set(name, rank);
      }
    }
  }
  const inputs = b.readAll(selected);
  const output = spec.outputField;
  b.write(output, b.env.fields.has(output) ? "modified" : "created", inputs, {
    tojson: { ...spec, fields: [...selected], types }, detail: "tojson", jsonKind: "object",
    partialReasons: unknown ? [b.partial("open_tojson")] : undefined,
  });
}

function returnFields(b: TransferBuilder): void {
  const names = stringArgs(b.command).filter((f) => !/^\d+$/.test(f)).map((f) => f.replace(/^\$/, ""));
  for (const [key, value] of Object.entries(b.command.options)) {
    if (key !== "count" && typeof value === "string") names.push(value);
  }
  const inputs = b.canonical === "return" && names.length ? b.readAll(names)
    : b.readAll([...b.env.fields.keys()].filter((f) => !f.startsWith("_")));
  b.project(true);
  b.env.shape = "table";
  b.stage.cardinality = "reduce";
  b.stage.order = "unknown";
  b.write("search", "created", inputs, { detail: b.canonical });
}

function extractFields(b: TransferBuilder, spl: string): void {
  const { sourceField, captures, isSed, offsetField, multivalue } = extractRexCaptures(spl, b.command);
  const src = b.read(sourceField);
  if (b.isAbsent(src)) return;
  if (isSed) {
    b.write(sourceField, "modified", [src], { presence: src.presence, detail: "rex mode=sed" });
    return;
  }
  for (const field of captures) b.write(field, "extracted", [src], { presence: "may", multivalue, detail: "rex" });
  if (offsetField) b.write(offsetField, "extracted", [src], { presence: "may", multivalue, detail: "offset_field" });
}

function modifyField(b: TransferBuilder, name?: string): void {
  if (!name) return;
  const src = b.read(name);
  if (b.isAbsent(src)) return;
  const dest = b.canonical === "bin" ? String(b.command.options.alias ?? name) : name;
  const multi = b.canonical === "makemv" || b.canonical === "mvcombine";
  if (b.canonical === "mvexpand") b.stage.cardinality = "expand";
  if (b.canonical === "mvcombine") b.stage.cardinality = "reduce";
  const action = b.env.fields.has(dest) ? "modified" : "created";
  b.write(dest, action, [src], { detail: b.canonical, multivalue: multi, presence: src.presence });
}

export function streamingCommand(b: TransferBuilder, spl: string): boolean {
  const { command: cmd, canonical, stage } = b;
  const args = stringArgs(cmd);
  const opts = cmd.options;
  switch (canonical) {
    case "where": case "fieldformat": {
      const fields = new Set<string>();
      for (const { value } of cmd.args) {
        if (value && typeof value === "object" && "kind" in value) collectExprFields(value as Expression, fields, spl);
      }
      b.readAll(fields);
      if (canonical === "where") stage.cardinality = "reduce";
      break;
    }
    case "tojson": tojson(b, spl); break;
    case "rex": extractFields(b, spl); break;
    case "regex":
      b.read(String(opts.field ?? "_raw"));
      stage.cardinality = "reduce";
      break;
    case "spath": {
      const input = b.read(String(opts.input ?? "_raw"));
      if (b.isAbsent(input)) break;
      const path = opts.path ?? args[0];
      const output = opts.output ?? path;
      if (output) b.write(String(output), "extracted", [input], {
        presence: "may", multivalue: String(path).includes("{}"), detail: String(path ?? "spath"),
      });
      else {
        b.env.closed = false;
        b.partial("automatic_extraction");
      }
      break;
    }
    case "bin": case "makemv": case "mvexpand": case "mvcombine":
      modifyField(b, args[0]);
      break;
    case "strcat": {
      const target = args.at(-1);
      if (!target) break;
      const inputs: FieldValue[] = [];
      for (const arg of cmd.args.slice(0, -1)) {
        const quote = "quote" in arg ? arg.quote : spl[arg.start.offset];
        if (typeof arg.value === "string" && quote !== '"') inputs.push(b.read(arg.value));
      }
      b.write(target, b.env.fields.has(target) ? "modified" : "created", inputs, { detail: canonical });
      break;
    }
    case "transaction": {
      const keys = b.readAll(args);
      const inputs = [...keys, ...b.readAll(["_time"])];
      b.write("duration", "aggregated", inputs);
      b.write("eventcount", "aggregated", keys);
      stage.cardinality = "reduce";
      stage.order = "unknown";
      break;
    }
    case "format": case "return": returnFields(b); break;
    case "sort": case "dedup": {
      const fields = orderingSlots(b.command).reads;
      b.readAll(fields);
      if (canonical === "sort") {
        b.env.sortKey = fields[0];
        stage.order = "sorted";
      } else stage.cardinality = "reduce";
      break;
    }
    case "head": case "tail": stage.cardinality = "reduce"; break;
    case "reverse": stage.order = stage.sortKeyIn ? "sorted" : "unknown"; break;
    default: return false;
  }
  return true;
}
