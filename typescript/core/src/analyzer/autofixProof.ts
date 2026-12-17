// Role: Compare syntax, protected text, field dependencies and output shape before certifying a rewrite.
import type { Command, Expression } from "../ast.js";
import type { ValidationResult } from "../models/result.js";
import { guardedTokens } from "./autofixTransaction.js";
import type { FilterNode } from "./filterTreeTypes.js";
import type { FieldLineageGraph } from "./lineageTypes.js";

/** Exclude dynamic names, subsearches, unexpanded placeholders and runtime-dependent calls. */
function pureExpression(expr: Expression, depth = 0): boolean {
  if (depth > 64) return false;
  switch (expr.kind) {
    case "Literal": return ["number", "string", "boolean", "null"].includes(expr.type);
    case "FieldRef": return !/[$`{}]/.test(expr.name);
    case "UnaryOp": return pureExpression(expr.operand, depth + 1);
    case "BinaryOp": return pureExpression(expr.left, depth + 1) && pureExpression(expr.right, depth + 1);
    case "FunctionCall":
      return /^(?:if|case|coalesce|lower|upper|trim|round|abs|len|tostring|tonumber|null|isnull|isnotnull)$/i.test(expr.name)
        && expr.args.every((arg) => pureExpression(arg, depth + 1));
    default: return false;
  }
}

export function pureEval(cmd: Command): boolean {
  return !cmd.subsearch && cmd.args.length > 0 && cmd.args.every(({ value }) => {
    const expr = value as Expression;
    return expr?.kind === "Assignment" && !expr.dynamicFields?.length &&
      !/[$`{}]/.test(expr.field_name) && pureExpression(expr.value);
  });
}

function filterShape(node: FilterNode): unknown {
  return [node.kind, node.field, node.operator, node.value, node.values, node.comment, node.partial,
    node.children?.map(filterShape)];
}

/** Normalize only the two documented command equivalences. All other stage text is invariant. */
function commandShape(result: ValidationResult): unknown[] {
  const out: unknown[] = [];
  const source = result._lexSpl!;
  for (const [i, cmd] of result.ast!.commands.entries()) {
    const stage = result.lineage!.stages[i];
    const name = cmd.name.toLowerCase();
    const raw = source.slice(cmd.start.offset, cmd.end.offset);
    if (name === "eval" && pureEval(cmd)) {
      for (const arg of cmd.args) {
        // Preserve the exact expression spelling as well as the parsed operator/dependency tree.
        out.push([name, source.slice(arg.start.offset, arg.end.offset), arg.value]);
      }
    } else {
      const normalized = name === "join" ? raw.replace(/^(join) type=inner(?=\s|\[|$)/i, "$1") : raw;
      const roles = (cmd.subsearches ?? (cmd.subsearch ? [cmd.subsearch] : [])).map((b) => b.role);
      out.push([name, normalized, roles, stage?.category, stage?.dataShape,
        stage?.reads, stage?.writes, stage?.dropped, stage?.dropsUnmentioned,
        stage?.cardinality, stage?.order, stage?.sortKeyIn, stage?.sortKeyOut, stage?.opaque]);
    }
  }
  return out;
}

/** Renumber by write order, not by stage: merging eval changes stage IDs but must not rewire any read. */
function dependencies(graph: FieldLineageGraph): unknown[] {
  const versions = new Map<string, number>();
  const scopes = new Map<string, number>();
  const writes = graph.nodes.map((node, index) => {
    versions.set(node.id, index);
    const scope = node.scopeId ?? "root";
    if (!scopes.has(scope)) scopes.set(scope, scopes.size);
    return [scopes.get(scope), node.field, node.action, node.expression, node.sourceDetail,
      node.presence, node.multivalue];
  });
  const edges = graph.edges.map((edge) => [
    versions.get(edge.fromNodeId) ?? edge.fromNodeId, versions.get(edge.toNodeId) ?? edge.toNodeId,
    edge.kind, edge.fromField, edge.toField,
  ]);
  return [writes, edges];
}

function semantics(result: ValidationResult): string {
  const graph = result.lineage!;
  const schema = result.outputSchema!;
  const aliases = graph.finalFields.map((f) => {
    const origin = graph.outputOrigins[f];
    return [f, origin?.rootFields, origin?.externalSources];
  });
  const outputs = schema.fields.map((field) => [field.field, field.isJson, field.presence,
    field.multivalue, field.partialReasons, field.schema, field.flattenedKeys]);
  const assignments = schema.assignmentSnapshots?.map((item) => [item.field, item.schema]);
  const filters = result.filterStages!.map((stage) => [stage.mode, stage.comment, filterShape(stage.root)]);
  const guarded = guardedTokens(result.spl).map((token) => [token.kind, result.spl.slice(token.start, token.end)]);
  const macros = result.macroExpansion?.expansions.map((m) => [m.macroName, m.args, m.status, m.expandedText]);
  return JSON.stringify([result.profile, guarded, macros, commandShape(result), filters, aliases,
    dependencies(graph), outputs, assignments],
    (key, value) => {
      if (key === "stageIndex") return undefined;
      if ((key === "start" || key === "end" || key === "expandedStart" || key === "expandedEnd") &&
          value && typeof value.offset === "number") return undefined;
      return value;
    });
}

export function canVerify(result: ValidationResult): boolean {
  return !!(result.is_valid && !result.errors.length && !result.incomplete && result.ast?.commands.length &&
    result._lexSpl && result.lineage && result.filterStages && result.outputSchema && !result.macroExpansion?.partial);
}

export function equivalent(before: ValidationResult, after: ValidationResult): boolean {
  if (!canVerify(before) || !canVerify(after)) return false;
  return semantics(before) === semantics(after);
}
