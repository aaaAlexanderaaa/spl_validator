// Role: Project the shared field-transfer graph into JSON schemas and per-assignment snapshots.
import type { Expression, Pipeline } from "../ast.js";
import { fieldTransferFor } from "./fieldTransfer.js";
import type { FieldTransfer, FieldValue, FieldWrite, TransferStage } from "./fieldTransferTypes.js";
import {
  DEFAULT_MAX_SCHEMA_DEPTH,
  DEFAULT_MAX_SCHEMA_NODES,
  isJsonSchemaValue,
} from "./outputSchemaTypes.js";
import type {
  FlattenedOutputKey, JsonAssignmentSnapshot, JsonObjectProperty, JsonSchemaNode,
  OutputFieldSchema, OutputSchemaOptions, OutputSchemaSummary,
} from "./outputSchemaTypes.js";
import { cloneJsonSchemaNode, createBudget, mergeJsonNodes, partial } from "./outputSchemaMerge.js";
import type { NodeBudget, SourceSpan } from "./outputSchemaMerge.js";
import { flattenJsonSchemaNode, markPathCollisions } from "./outputSchemaFlatten.js";
import { evalSchemaExpression, jsonLiteralToNode } from "./outputSchemaEval.js";
import { readJsonPath } from "./outputSchemaOps.js";

export * from "./outputSchemaTypes.js";
export { flattenJsonSchemaNode } from "./outputSchemaFlatten.js";

type StageSchemas = Map<number, Map<string, JsonSchemaNode>>;

function nodeReasons(root: JsonSchemaNode): string[] {
  const reasons = new Set<string>();
  const visit = (node: JsonSchemaNode): void => {
    for (const reason of node.partialReasons ?? []) reasons.add(reason);
    if (node.kind === "unknown") reasons.add(node.reason ?? "unknown_json_value");
    if (node.kind === "object") {
      if (node.hasDynamicKeys) reasons.add("dynamic_json_key");
      for (const property of node.properties) visit(property.value);
    }
    if (node.kind === "array") node.items.forEach(visit);
    if (node.kind === "union") node.variants.forEach(visit);
  };
  visit(root);
  return [...reasons];
}

function nullLiteral(): JsonSchemaNode {
  return { kind: "literal", valueType: "null", value: null };
}

/** Per-analysis state only. All keys are versioned ValueIds, not user-visible names. */
class SchemaProjection {
  readonly assignmentSnapshots: JsonAssignmentSnapshot[] = [];
  readonly stageSchemas: StageSchemas = new Map();
  private readonly values = new Map<string, JsonSchemaNode>();
  private readonly origins = new Map<string, string[]>();
  private readonly spans = new Map<string, SourceSpan>();
  private readonly partialReasons = new Set<string>();
  private readonly maxDepth: number;
  private readonly maxNodes: number;

  constructor(private readonly spl: string, opts?: OutputSchemaOptions) {
    const depth = opts?.maxDepth ?? DEFAULT_MAX_SCHEMA_DEPTH;
    this.maxDepth = Number.isFinite(depth) ? Math.max(0, Math.min(depth, 256)) : DEFAULT_MAX_SCHEMA_DEPTH;
    this.maxNodes = opts?.maxNodes ?? DEFAULT_MAX_SCHEMA_NODES;
  }

  private roots(value: FieldValue): string[] {
    return this.origins.get(value.valueId) ?? [value.field];
  }

  private schema(value: FieldValue | undefined): JsonSchemaNode | undefined {
    if (!value) return undefined;
    const found = this.values.get(value.valueId);
    if (!found) return undefined;
    return value.presence === "must" ? found : { ...found, nullable: true };
  }

  private evaluate(stage: TransferStage, write: FieldWrite, expr: Expression): JsonSchemaNode {
    const bindings = new Map<string, JsonSchemaNode>();
    const origins = new Map<string, string[]>();
    const constants = new Map<string, unknown>();
    for (const value of write.inputs) {
      const bound = this.schema(value);
      if (bound) bindings.set(value.field, bound);
      if (value.constant !== undefined) constants.set(value.field, value.constant);
      origins.set(value.field, this.roots(value));
    }
    const evaluated = evalSchemaExpression(expr, {
      spl: this.spl, maxDepth: this.maxDepth, maxNodes: this.maxNodes, stageIndex: stage.index,
      bindings, origins, constants,
    }, createBudget(this.maxNodes));
    // Materialize at most one bounded tree, including repeated references through wildcard writes.
    return cloneJsonSchemaNode(evaluated, createBudget(this.maxNodes), 0, this.maxDepth);
  }

  private convert(
    input: FieldValue, schema: JsonSchemaNode | undefined, type: string,
    stageIndex: number, budget: NodeBudget,
  ): JsonSchemaNode | undefined {
    const field: JsonSchemaNode = { kind: "field", field: input.field, originFields: this.roots(input) };
    // none preserves a string without re-parsing it. Only json and auto can embed it.
    if (type === "str" || type === "none") return field;
    if (schema && (type === "json" || type === "auto")) {
      return cloneJsonSchemaNode(schema, budget, 1, this.maxDepth, input.field);
    }
    const raw = input.constant;
    if (schema && (type === "num" || type === "bool")) return undefined;
    if (raw === undefined) return field;
    let converted = raw;
    if (type === "num") {
      if (typeof raw !== "number" && (typeof raw !== "string" || !raw.trim())) return undefined;
      converted = Number(raw);
      if (!Number.isFinite(converted)) return undefined;
    } else if (type === "bool") {
      if (typeof raw === "number") converted = raw !== 0;
      else if (/^(?:true|t|yes)$/i.test(String(raw))) converted = true;
      else if (/^(?:false|f|no)$/i.test(String(raw))) converted = false;
      else return undefined;
    } else if (typeof raw === "string" && (type === "json" || type === "auto")) {
      try { converted = JSON.parse(raw); }
      catch { return type === "auto" ? field : undefined; }
    }
    return jsonLiteralToNode(converted, stageIndex, budget, 1, this.maxDepth);
  }

  private tojson(stage: TransferStage, write: FieldWrite): JsonSchemaNode {
    const spec = write.tojson!;
    const stageIndex = stage.index;
    const properties: JsonObjectProperty[] = [];
    const budget = createBudget(this.maxNodes);
    const result: JsonSchemaNode = { kind: "object", properties, stageIndex };
    for (const input of write.inputs) {
      if (budget.remaining-- <= 0) return partial(result, "node_budget_exceeded");
      const key = input.field;
      const conversion = (spec.types[key] ?? spec.defaultType ?? "none").toLowerCase();
      const existing = this.schema(input);
      const convert = (schema?: JsonSchemaNode) =>
        this.convert(input, schema, conversion, stageIndex, budget) ?? (spec.fillNull ? nullLiteral() : undefined);
      let value: JsonSchemaNode | undefined;
      if (input.multivalue || (existing?.kind === "array" && existing.multivalue)) {
        const elements = existing?.kind === "array" && existing.multivalue ? existing.items : [existing];
        const items = elements.map(convert).filter((v): v is JsonSchemaNode => !!v);
        value = { kind: "array", items, homogeneous: true, stageIndex };
      } else value = convert(existing);
      if (!value) continue;
      const canSkip = ["num", "bool", "json"].includes(conversion) && input.constant === undefined && !existing;
      const optional = !spec.fillNull && (input.presence !== "must" || canSkip);
      properties.push({ key, conversion, value, stageIndex, ...(optional ? { optional: true } : {}) });
    }
    return result;
  }

  private projectWrite(stage: TransferStage, write: FieldWrite): JsonSchemaNode | undefined {
    if (write.assignment) return this.evaluate(stage, write, write.assignment.value);
    if (write.tojson) return this.tojson(stage, write);
    const first = write.inputs[0];
    const source = this.schema(first);
    const stageIndex = stage.index;
    const budget = createBudget(this.maxNodes);
    if (write.branch) {
      const candidates = write.inputs.map((input) => this.schema(input));
      if (!candidates.some(Boolean)) return undefined;
      if (candidates.length === 1) return candidates[0];
      const variants = candidates.map((value, index): JsonSchemaNode =>
        value ?? { kind: "field", field: write.inputs[index]!.field });
      return mergeJsonNodes(variants, budget, 0, this.maxDepth, stageIndex);
    }
    if (write.aggregation) {
      const agg = write.aggregation;
      const fn = agg.function.toLowerCase();
      if (!["values", "list", "first", "last", "latest", "earliest"].includes(fn)) return undefined;
      // values(eval(lower(p))) reads p, but its value is not the original JSON object.
      const nested = agg.wrappedEval && agg.args[0];
      const operand = nested ? this.evaluate(stage, write, nested) : write.inputs.length === 1 ? source : undefined;
      if (!operand || !isJsonSchemaValue(operand)) return undefined;
      const via = nested ? undefined : first?.field;
      if (fn === "values" || fn === "list") {
        if (operand.kind === "array" && operand.multivalue) return operand;
        return {
          kind: "array", homogeneous: true, multivalue: true, stageIndex,
          items: [cloneJsonSchemaNode(operand, budget, 1, this.maxDepth, via)],
        };
      }
      return cloneJsonSchemaNode(operand, budget, 0, this.maxDepth, via);
    }
    if (["passthrough", "grouped", "renamed"].includes(write.action)) return source;
    if (write.lookup?.outputNew) return this.schema(stage.before.get(write.field));
    if (write.inlineValues?.length) {
      const rows: JsonSchemaNode[] = [];
      for (const value of write.inlineValues) {
        rows.push(jsonLiteralToNode(value, stageIndex, budget, 0, this.maxDepth));
        if (budget.remaining <= 0 && rows.length < write.inlineValues.length) {
          rows.push({ kind: "unknown", reason: "node_budget_exceeded" });
          break;
        }
      }
      return mergeJsonNodes(rows, createBudget(this.maxNodes), 0, this.maxDepth, stageIndex);
    }
    if (stage.canonical === "makeresults" && write.constant && typeof write.constant === "object") {
      return jsonLiteralToNode(write.constant, stageIndex, budget, 0, this.maxDepth);
    }
    if (!source) return undefined;
    if (stage.canonical === "mvexpand") {
      // A JSON array in a single value is not a Splunk multivalue.
      if (source.kind !== "array" || !source.multivalue) return source;
      return mergeJsonNodes(source.items, budget, 0, this.maxDepth, stageIndex);
    }
    if (stage.canonical === "spath" && write.detail) {
      const value = readJsonPath(source, { key: write.detail, dynamic: false }, false, {
        stageIndex, maxDepth: this.maxDepth, budget,
      });
      return write.multivalue && value.kind === "array" ? { ...value, multivalue: true } : value;
    }
    // A new scalar write (rex, bin, makemv, lookup OUTPUT, etc.) has no inherited tree.
    return undefined;
  }

  private record(stage: TransferStage, write: FieldWrite, stageSnap: Map<string, JsonSchemaNode>): void {
    const { field, valueId, assignment, assignmentIndex } = write;
    const roots = new Set(write.inputs.flatMap((input) => this.roots(input)));
    if (roots.size) this.origins.set(valueId, [...roots]);
    const node = this.projectWrite(stage, write);
    const schema = isJsonSchemaValue(node) ? node : undefined;
    if (node?.kind === "unknown" && node.reason) this.partialReasons.add(node.reason);
    if (node && (schema || (node.kind === "array" && node.multivalue))) this.values.set(valueId, node);
    if (schema) {
      const inheritedSpan = ["passthrough", "grouped", "renamed"].includes(write.action) && write.inputs[0]
        ? this.spans.get(write.inputs[0].valueId) : undefined;
      const span = inheritedSpan ?? assignment ?? write.aggregation ?? stage.command;
      this.spans.set(valueId, { start: span.start, end: span.end });
      stageSnap.set(field, schema);
    } else stageSnap.delete(field);
    if (assignment && assignmentIndex !== undefined) {
      this.assignmentSnapshots.push({
        scopeId: stage.scopeId, stageIndex: stage.index, assignmentIndex, field, valueId,
        start: assignment.start, end: assignment.end, ...(schema ? { schema } : {}),
      });
    }
  }

  private visit(transfer: FieldTransfer): void {
    for (const reason of transfer.partialReasons ?? []) this.partialReasons.add(reason);
    for (const stage of transfer.stages) {
      for (const reason of stage.partialReasons ?? []) this.partialReasons.add(reason);
      const stageSnap = new Map<string, JsonSchemaNode>();
      let next = 0;
      for (const branch of stage.branches) {
        this.visit(branch);
        if (stage.canonical !== "foreach") continue;
        // Each iteration inherits the previous one's writes, not the stage-start snapshot.
        while (next < stage.writes.length) {
          const write = stage.writes[next]!;
          if (branch.final.get(write.field)?.valueId !== write.inputs.at(-1)?.valueId) break;
          this.record(stage, write, stageSnap);
          next++;
        }
      }
      for (; next < stage.writes.length; next++) this.record(stage, stage.writes[next]!, stageSnap);
      if (stage.scopeId === "root" && stageSnap.size) this.stageSchemas.set(stage.index, stageSnap);
    }
  }

  run(transfer: FieldTransfer): OutputSchemaSummary {
    this.visit(transfer);
    const fields: OutputFieldSchema[] = [];
    const jsonFields: OutputFieldSchema[] = [];
    const allFlattenedPaths: FlattenedOutputKey[] = [];
    for (const [field, value] of transfer.final) {
      const node = this.schema(value);
      const schema = isJsonSchemaValue(node) ? node : undefined;
      const reasons = new Set(value.partialReasons);
      if (schema) for (const reason of nodeReasons(schema)) reasons.add(reason);
      for (const reason of reasons) this.partialReasons.add(reason);
      const presence = value.presence === "must" && schema?.nullable ? "may" : value.presence;
      const flattenedKeys = schema ? flattenJsonSchemaNode(field, schema, this.maxDepth) : [];
      const entry: OutputFieldSchema = {
        field, isJson: Boolean(schema), flattenedKeys, presence,
        ...(value.multivalue || (node?.kind === "array" && node.multivalue) ? { multivalue: true } : {}),
        ...(reasons.size ? { partialReasons: [...reasons] } : {}),
        ...(schema ? { schema, ...this.spans.get(value.valueId) } : {}),
      };
      fields.push(entry);
      if (schema) {
        jsonFields.push(entry);
        allFlattenedPaths.push(...flattenedKeys);
      }
    }
    markPathCollisions(allFlattenedPaths);
    return {
      fields, jsonFields, allFlattenedPaths, assignmentSnapshots: this.assignmentSnapshots,
      ...(this.partialReasons.size ? { partialReasons: [...this.partialReasons] } : {}),
    };
  }
}

export function analyzeOutputSchema(
  pipeline: Pipeline,
  spl: string,
  options?: OutputSchemaOptions,
): OutputSchemaSummary {
  try {
    return new SchemaProjection(spl, options).run(fieldTransferFor(pipeline, spl, options));
  } catch {
    // The tolerant editor surface must distinguish inference failure from a proven empty output.
    return { fields: [], jsonFields: [], allFlattenedPaths: [], assignmentSnapshots: [], partialReasons: ["schema_incomplete"] };
  }
}

export function collectStageJsonSchemas(
  pipeline: Pipeline,
  spl: string,
  options?: OutputSchemaOptions,
): StageSchemas {
  try {
    const projection = new SchemaProjection(spl, options);
    projection.run(fieldTransferFor(pipeline, spl, options));
    return projection.stageSchemas;
  } catch {
    return new Map();
  }
}
