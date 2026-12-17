// Role: Scoped subpipeline execution summaries, row/column joins and bounded foreach bindings.
import type { Argument, Pipeline, Subsearch } from "../ast.js";
import { getLookupSchema, type ProjectContext } from "../context.js";
import { boolOpt, collectExprFields, extractJoinKeys, stringArgs } from "./lineageExtractors.js";
import {
  inheritEnv, inherited, initialEnv, matchPattern, matchedFields,
  type FieldEnv, type TransferBuilder,
} from "./fieldTransferState.js";
import type { FieldMap, FieldTransfer, FieldValue } from "./fieldTransferTypes.js";

export interface BranchRequest {
  pipeline: Pipeline;
  scopeId: string;
  env: FieldEnv;
}
type BranchSteps<T> = Generator<BranchRequest, T, FieldTransfer>;

function unionRows(b: TransferBuilder): void {
  const branches = b.stage.branches;
  const append = b.canonical === "append" || b.canonical === "appendpipe";
  const data: FieldMap[] = append ? [b.stage.before] : [];
  const names = new Set(data[0]?.keys());
  for (const branch of branches) {
    data.push(branch.final);
    for (const field of branch.final.keys()) names.add(field);
  }
  if (!branches.length) {
    b.opaque("unresolved_dataset");
    return;
  }
  const incomplete = b.stage.partialReasons?.some((tag) => tag.startsWith("unresolved_")) ?? false;
  const closed = (!append || b.stage.knownIn) && branches.every((br) => br.known) && !incomplete;
  b.project(closed);
  b.stage.cardinality = "expand";
  b.stage.order = "unknown";
  if (!closed) {
    b.env.exclusions = [];
    b.env.dropped.clear();
  }
  for (const name of names) {
    const values: FieldValue[] = [];
    for (const table of data) {
      const value = table.get(name);
      if (value) values.push(value);
    }
    const sources = [...new Set(values)];
    const complete = !incomplete && values.length === data.length;
    if (complete && sources.length === 1 && b.stage.before.get(name) === sources[0]) {
      b.env.fields.set(name, sources[0]!);
      continue;
    }
    const always = complete && sources.every((v) => v.presence === "must");
    const constant = always && sources.every((v) => v.constant === sources[0]!.constant) ? sources[0]!.constant : undefined;
    b.write(name, "passthrough", sources, {
      branch: true, presence: always ? "must" : "may", constant,
      multivalue: sources.every((v) => v.multivalue), detail: b.canonical,
      jsonKind: sources.every((v) => v.jsonKind === sources[0]!.jsonKind) ? sources[0]!.jsonKind : undefined,
    });
  }
}

function appendColumns(b: TransferBuilder): void {
  const { command, stage } = b;
  const right = stage.branches[0];
  const isJoin = b.canonical === "join";
  const overwrite = isJoin ? boolOpt(command.options.overwrite, true) : boolOpt(command.options.override);
  const leftJoin = /^(left|outer)$/i.test(String(command.options.type ?? "inner"));
  const keys = new Set(isJoin ? extractJoinKeys(command) : []);
  const rightKeys = new Set<string>();
  if (isJoin && command.clauses.WHERE?.condition) {
    const refs = new Set<string>();
    const prefix = String(command.options.right ?? "") + ".";
    collectExprFields(command.clauses.WHERE.condition, refs);
    for (const name of refs) if (name.startsWith(prefix)) rightKeys.add(name.slice(prefix.length));
  }
  if (isJoin && !keys.size && !command.clauses.WHERE && right) {
    for (const f of right.final.keys()) if (stage.before.has(f) && !f.startsWith("_")) keys.add(f);
  }
  b.readAll(keys);
  if (!right) {
    b.opaque("unresolved_dataset");
    return;
  }
  const branchReads = rightKeys.size ? rightKeys : keys;
  if (branchReads.size) stage.branchReads = [{ scopeId: right.scopeId, fields: [...branchReads] }];
  if (isJoin) stage.cardinality = Number(command.options.max ?? 1) !== 1 ? "unknown" : leftJoin ? "preserve" : "reduce";
  if (!right.known) b.env.closed = false;
  for (const [field, value] of right.final) {
    const current = stage.before.get(field);
    if (field.startsWith("_") && (!isJoin || current)) continue;
    if (current && (!overwrite || (keys.has(field) && !rightKeys.size))) continue;
    const conditional = leftJoin || !isJoin;
    const inputs = conditional && current ? [current, value] : [value];
    const always = value.presence === "must" && (!conditional || current?.presence === "must");
    b.write(field, "enriched", inputs, {
      branch: true, presence: always ? "must" : "may", detail: b.canonical,
      multivalue: inputs.every((v) => v.multivalue), constant: conditional ? undefined : value.constant,
      jsonKind: inputs.every((v) => v.jsonKind === value.jsonKind) ? value.jsonKind : undefined,
    });
  }
}

interface Binding {
  strings: Record<string, string>;
  item?: unknown;
  index?: number;
}

function instantiate(pipeline: Pipeline, binding: Binding): Pipeline {
  // Bind only data slots of an already-parsed tree. No new SPL is parsed or run.
  const seen = new Map<object, unknown>();
  const clone = (value: unknown): unknown => {
    if (typeof value === "string") {
      return value.replace(/<<([a-z0-9_]+)>>/gi, (whole: string, key: string) => (
        Object.hasOwn(binding.strings, key) ? binding.strings[key]! : whole
      ));
    }
    if (!value || typeof value !== "object") return value;
    if (seen.has(value)) return seen.get(value);
    if (Array.isArray(value)) {
      const items = value.map(clone);
      seen.set(value, items);
      return items;
    }
    const node = value as Record<string, unknown>;
    if (node.kind === "FieldRef" && binding.index !== undefined && ["<<ITEM>>", "<<ITER>>"].includes(String(node.name))) {
      const literal = node.name === "<<ITEM>>" ? binding.item : binding.index;
      if (literal !== undefined) {
        return { kind: "Literal", start: node.start, end: node.end, value: literal, type: typeof literal };
      }
    }
    const result = Object.fromEntries(Object.entries(node).map(([key, entry]) => [key, clone(entry)]));
    seen.set(value, result);
    return result;
  };
  return clone(pipeline) as Pipeline;
}

function* bindings(b: TransferBuilder): Generator<Binding> {
  const patterns = stringArgs(b.command);
  const opts = b.command.options;
  if (opts.mode && String(opts.mode).toLowerCase() !== "multifield") {
    const name = patterns[0];
    if (!name) return;
    const src = b.read(name);
    let data = src.constant;
    if (typeof data === "string" && opts.mode === "json_array") {
      try { data = JSON.parse(data); } catch { data = undefined; }
    }
    if (Array.isArray(data)) {
      for (const [index, item] of data.entries()) yield { strings: { ITER: String(index), ITEM: String(item) }, item, index };
    } else {
      b.partial("open_iteration");
      yield { strings: { ITEM: name } };
    }
    return;
  }
  if (!patterns.length) patterns.push("*");
  const seen = new Set<string>();
  for (const pattern of patterns) {
    if (!b.stage.knownIn && pattern.includes("*")) b.partial("open_foreach");
    for (const field of matchedFields([pattern], b.stage.before)) {
      if (seen.has(field)) continue;
      seen.add(field);
      if (!b.stage.before.has(field) && (b.stage.knownIn || b.droppedBy(field))) continue;
      const parts = matchPattern(field, pattern)!;
      const strings: Record<string, string> = {
        FIELD: field, MATCHSTR: parts.join(""), MATCHSEG1: parts[0] ?? "",
        MATCHSEG2: parts[1] ?? "", MATCHSEG3: parts[2] ?? "",
      };
      for (const [slot, key] of Object.entries({
        fieldstr: "FIELD", matchstr: "MATCHSTR", matchseg1: "MATCHSEG1", matchseg2: "MATCHSEG2", matchseg3: "MATCHSEG3",
      })) {
        if (opts[slot]) strings[String(opts[slot]).replace(/^<<|>>$/g, "")] = strings[key]!;
      }
      b.read(field);
      yield { strings };
    }
  }
}

function* foreach(b: TransferBuilder, sub: Subsearch, scope: string, budget: { remaining: number }): BranchSteps<void> {
  if (!sub.pipeline) return b.opaque("unresolved_template");
  let iteration = 0;
  for (const binding of bindings(b)) {
    if (budget.remaining-- <= 0) {
      b.opaque("template_budget");
      return;
    }
    const bound = instantiate(sub.pipeline, binding);
    const childScope = iteration === 0 ? scope : scope + ":" + iteration;
    const child = yield { pipeline: bound, scopeId: childScope, env: inheritEnv(b.env) };
    b.stage.branches.push(child);
    for (const stage of child.stages) {
      for (const value of stage.readValues) {
        if (b.env.fields.get(value.field)?.valueId === value.valueId) b.recordRead(value);
      }
      if (stage.opaque) b.opaque("opaque_template");
    }
    for (const f of b.env.fields.keys()) if (!child.final.has(f)) b.drop(f);
    for (const [field, value] of child.final) {
      const old = b.env.fields.get(field);
      if (value.valueId === old?.valueId) continue;
      const uncertain = b.stage.partialReasons?.some((tag) => tag.startsWith("open_iteration:"));
      b.write(field, old ? "modified" : "created", uncertain && old ? [old, value] : [value], {
        ...inherited(value), branch: true, detail: "foreach",
        ...(uncertain ? { presence: "may", constant: undefined, partialReasons: b.stage.partialReasons } : {}),
      });
    }
    b.env.closed = child.known;
    iteration++;
  }
}

// A named lookup has the same column contract as inputlookup, not a field
// called "inputlookup:name". Use the reference span; do not synthesize text.
function namedLookup(arg: Argument, name: string): Pipeline {
  const { start, end } = arg;
  return {
    start, end,
    commands: [{
      name: "inputlookup", start, end, args: [{ start, end, value: name }],
      aggregations: [], clauses: {}, options: {}, subsearch: null,
    }],
  };
}

export function* transferBranches(
  b: TransferBuilder, budget: { remaining: number }, context?: ProjectContext,
): BranchSteps<boolean> {
  const { command, canonical } = b;
  const subs = command.subsearches ?? (command.subsearch ? [command.subsearch] : []);
  for (const [i, sub] of subs.entries()) {
    const scope = b.scopeId + "/" + b.index + ":" + i;
    if (sub.role === "template" || canonical === "foreach") {
      yield* foreach(b, sub, scope, budget);
    } else if (sub.pipeline) {
      const env = sub.role === "inherit" || canonical === "appendpipe" ? inheritEnv(b.env) : initialEnv();
      const child = yield { pipeline: sub.pipeline, scopeId: scope, env };
      b.stage.branches.push(child);
    } else b.partial("unresolved_branch");
  }
  if (canonical === "join" || canonical === "union") {
    let ordinal = subs.length;
    for (const arg of command.args) {
      if (typeof arg.value !== "string") continue;
      const ref = /^(inputlookup|savedsearch|datamodel):(.+)$/i.exec(arg.value);
      if (!ref) continue;
      if (ref[1]!.toLowerCase() !== "inputlookup" || !getLookupSchema(context, ref[2]!)?.fields) {
        b.partial("unresolved_dataset");
        continue;
      }
      const scopeId = b.scopeId + "/" + b.index + ":" + ordinal++;
      const child = yield { pipeline: namedLookup(arg, ref[2]!), scopeId, env: initialEnv() };
      b.stage.branches.push(child);
    }
  }
  if (["append", "appendpipe", "union", "multisearch"].includes(canonical)) unionRows(b);
  else if (canonical === "join" || canonical === "appendcols") appendColumns(b);
  else if (canonical === "map") b.opaque("map_search");
  else if (canonical !== "foreach") return false;
  return true;
}
