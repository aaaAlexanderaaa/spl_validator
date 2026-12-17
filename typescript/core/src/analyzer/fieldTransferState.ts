// Role: Stage-local snapshots, field versions, wildcard expansion and absence evidence.
import type { Command } from "../ast.js";
import type { Registry } from "../registry.js";
import { classifyStage } from "./lineageExtractors.js";
import type { DataShape, FieldAction } from "./lineageTypes.js";
import type {
  DropSite, FieldMap, FieldValue, FieldWrite, TransferStage,
} from "./fieldTransferTypes.js";

interface Exclusion {
  site: DropSite;
  patterns: string[];
  except: boolean;
}

export interface FieldEnv {
  fields: FieldMap;
  closed: boolean;
  shape: DataShape;
  exclusions: Exclusion[];
  dropped: Map<string, DropSite>;
  unknownStageIndex?: number;
  afterAggregation: boolean;
  sortKey?: string;
  inheritedInput?: boolean;
}

export function initialEnv(): FieldEnv {
  return {
    fields: new Map(), closed: false, shape: "events", exclusions: [],
    dropped: new Map(), afterAggregation: false,
  };
}

export function inheritEnv(env: FieldEnv): FieldEnv {
  return { ...env, inheritedInput: true, fields: new Map(env.fields), dropped: new Map(env.dropped), exclusions: [...env.exclusions] };
}

// Only '*' is special. Literal fragments avoid regex interpolation/backtracking.
export function matchPattern(value: string, pattern: string): string[] | null {
  const parts = pattern.split("*");
  if (parts.length === 1) return value === pattern ? [] : null;
  if (!value.startsWith(parts[0]!)) return null;
  const captures: string[] = [];
  let start = parts[0]!.length;
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i]!;
    const at = i === parts.length - 1 ? value.length - part.length : value.indexOf(part, start);
    if (at < start || !value.startsWith(part, at)) return null;
    captures.push(value.slice(start, at));
    start = at + part.length;
  }
  return captures;
}

export function matchedFields(patterns: string[], fields: FieldMap): string[] {
  const out = new Set<string>();
  for (const pattern of patterns) {
    if (!pattern.includes("*")) out.add(pattern);
    else for (const field of fields.keys()) if (matchPattern(field, pattern)) out.add(field);
  }
  return [...out];
}

export function joinReasons(values: FieldValue[], extra?: string[]): string[] | undefined {
  const all = new Set(extra);
  for (const value of values) for (const reason of value.partialReasons ?? []) all.add(reason);
  return all.size ? [...all] : undefined;
}

export function inherited(value: FieldValue) {
  return { presence: value.presence, constant: value.constant, multivalue: value.multivalue, jsonKind: value.jsonKind };
}

type Details = Partial<Omit<FieldWrite, "field" | "valueId" | "action" | "inputs">>;

export class TransferBuilder {
  readonly stage: TransferStage;
  private readonly reads = new Map<string, FieldValue>();
  private readonly unresolved = new Map<string, FieldValue>();
  private readonly removed = new Set<string>();
  private readonly absent = new Set<FieldValue>();
  private readonly prefix: string;

  constructor(
    readonly env: FieldEnv, readonly scopeId: string, readonly index: number,
    readonly command: Command, readonly canonical: string, registry: Registry,
  ) {
    this.prefix = (scopeId === "root" ? "" : scopeId + "/") + "s" + index;
    const before = env.fields;
    env.fields = new Map(before);
    this.stage = {
      scopeId, index, command, canonical,
      category: classifyStage(canonical, registry),
      shape: env.shape, before, after: env.fields, knownIn: env.closed, knownOut: env.closed,
      reads: [], readValues: [], writes: [], dropped: [], missing: [], branches: [],
      dropsUnmentioned: false, order: "preserve", cardinality: "preserve",
      sortKeyIn: env.sortKey, afterAggregation: env.afterAggregation,
    };
  }

  private site(): DropSite {
    return { scopeId: this.scopeId, index: this.index, command: this.command.name };
  }

  droppedBy(name: string): DropSite | undefined {
    const explicit = this.env.dropped.get(name);
    if (explicit) return explicit;
    for (let i = this.env.exclusions.length - 1; i >= 0; i--) {
      const rule = this.env.exclusions[i]!;
      if (rule.patterns.some((p) => matchPattern(name, p)) !== rule.except) return rule.site;
    }
    return undefined;
  }

  // A failed read gets an unbound value, never a new binding in the environment.
  read(field: string): FieldValue {
    const found = this.env.fields.get(field);
    if (found) {
      this.recordRead(found);
      return found;
    }
    const prior = this.unresolved.get(field);
    if (prior) return prior;
    const droppedBy = this.droppedBy(field);
    const value: FieldValue = {
      field, valueId: this.prefix + ".missing." + this.stage.missing.length + ":" + field, presence: "unknown",
    };
    this.unresolved.set(field, value);
    this.recordRead(value);
    if (droppedBy || this.env.closed) this.absent.add(value);
    this.stage.missing.push({
      value, state: droppedBy || this.env.closed ? "absent" : "unknown", droppedBy,
      unknownStageIndex: droppedBy || this.env.closed ? undefined : this.env.unknownStageIndex,
    });
    return value;
  }

  isAbsent(value: FieldValue): boolean {
    return this.absent.has(value);
  }

  recordRead(value: FieldValue): void {
    this.reads.set(value.valueId, value);
  }

  readAll(fields: Iterable<string>): FieldValue[] {
    return [...new Set(fields)]
      .filter((name) => name && name !== "*" && !name.startsWith("`") && !name.includes("<<"))
      .map((name) => this.read(name));
  }

  write(field: string, action: FieldAction, inputs: FieldValue[] = [], extra: Details = {}): FieldWrite {
    const id = this.prefix + "." + this.stage.writes.length + ":" + field;
    const value: FieldWrite = {
      field, action, inputs, valueId: id, presence: "must", ...extra,
      partialReasons: joinReasons(inputs, extra.partialReasons),
    };
    this.stage.writes.push(value);
    this.unresolved.delete(field);
    this.env.fields.set(field, value);
    this.env.dropped.delete(field);
    return value;
  }

  drop(field: string): void {
    this.unresolved.delete(field);
    this.removed.add(field);
    this.env.fields.delete(field);
    this.env.dropped.set(field, this.site());
  }

  restrict(patterns: string[], except = false): void {
    this.env.exclusions.push({ patterns, except, site: this.site() });
  }

  project(closed: boolean): void {
    this.env.fields.clear();
    this.env.closed = closed;
    if (closed) this.env.unknownStageIndex = undefined;
    this.stage.dropsUnmentioned = true;
  }

  partial(reason: string): string {
    const tag = reason + ":stage_" + this.index + (this.scopeId === "root" ? "" : "@" + this.scopeId);
    const reasons = this.stage.partialReasons ??= [];
    if (!reasons.includes(tag)) reasons.push(tag);
    return tag;
  }

  // Unknown writes break certainty (including constant propagation) but retain
  // candidate upstream values so consumers can show conditional structure.
  opaque(reason: string): void {
    const tag = this.partial(reason);
    this.stage.opaque = tag;
    this.stage.order = "unknown";
    this.stage.cardinality = "unknown";
    this.env.closed = false;
    this.env.exclusions = [];
    this.env.dropped.clear();
    this.unresolved.clear();
    this.env.unknownStageIndex = reason === "unexpanded_macro" ? this.index : undefined;
    for (const [field, v] of this.env.fields) {
      this.env.fields.set(field, {
        valueId: v.valueId, field, presence: "unknown", partialReasons: joinReasons([v], [tag]),
      });
    }
  }

  finish(): TransferStage {
    const { stage, env } = this;
    for (const field of stage.before.keys()) if (!env.fields.has(field)) this.removed.add(field);
    for (const field of this.removed) {
      if (!env.fields.has(field)) {
        env.dropped.set(field, this.site());
        stage.dropped.push(field);
      }
    }
    stage.knownOut = env.closed;
    stage.shape = env.shape;
    stage.readValues = [...this.reads.values()];
    stage.reads = [...new Set(stage.readValues.map((v) => v.field))];
    if (stage.order === "unknown") env.sortKey = undefined;
    if (env.sortKey && stage.order === "preserve" && (
      (!env.fields.has(env.sortKey) && (env.closed || this.droppedBy(env.sortKey))) ||
      stage.writes.some((w) => w.field === env.sortKey && w.action !== "passthrough")
    )) env.sortKey = undefined;
    stage.sortKeyOut = env.sortKey;
    return stage;
  }
}
