// Role: Derive wildcard and index candidates from predicate nodes and prove filter motion against field versions.
import type { Command, Expression } from "../ast.js";
import type { Position } from "../tokens.js";
import type { FilterNode } from "./filterTreeTypes.js";
import { orderingSlots } from "./lineageExtractors.js";
import type { TransferStage } from "./fieldTransfer.js";

export function* leaves(root?: FilterNode): Generator<FilterNode> {
  const stack = root ? [root] : [];
  while (stack.length) {
    const node = stack.pop()!;
    if (node.children?.length) {
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]!);
    } else {
      yield node;
    }
  }
}

export function unquote(raw: string): string {
  return raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
}

/** Preserve the complete token, including quotes, without re-tokenizing comments or nested searches. */
export function* wildcardTerms(
  root: FilterNode | undefined, spl: string, position: (offset: number) => Position,
) {
  for (const node of leaves(root)) {
    if (!node.start || !node.end || node.partial || !["raw", "predicate", "in_list"].includes(node.kind)) continue;
    const rawValues = node.values ?? (node.value ? [node.value] : []);
    let cursor = node.start.offset;
    for (const raw of rawValues) {
      const target = unquote(raw);
      // Even non-wildcard values advance the cursor; a later token can be a substring of an earlier one.
      const at = node.kind === "in_list" ? spl.indexOf(raw, cursor) : node.end.offset - raw.length;
      if (at < cursor || at + raw.length > node.end.offset || !spl.startsWith(raw, at)) continue;
      cursor = at + raw.length;
      if (!target.startsWith("*") || target.length < 2) continue;
      yield { target, start: position(at), end: position(cursor) };
    }
  }
}

export function orderedDedup(cmd: Command, sortKeyIn?: string): boolean {
  return Boolean(sortKeyIn || "sortby" in cmd.options || orderingSlots(cmd).order.length);
}

export function canCountIndexed(search: Command, stats: Command): boolean {
  const indexed = ["index", "host", "sourcetype", "source", "_time"];
  if (search.subsearch || stats.subsearch || !search.predicate || stats.aggregations.length !== 1) return false;
  const count = stats.aggregations[0]!;
  if (count.function.toLowerCase() !== "count" || count.wrappedEval || count.args.length || count.agg_field) return false;
  if (stats.clauses.OVER || Object.keys(stats.options).length > 0) return false;
  if (stats.clauses.BY?.fields.some((field) => !indexed.includes(field))) return false;
  for (const node of leaves(search.predicate)) {
    const name = node.field?.toLowerCase() ?? "";
    if (node.kind !== "predicate" || node.operator !== "=" || !node.value || node.partial) return false;
    if (!indexed.includes(name) && !["earliest", "latest"].includes(name)) return false;
    if (/[*`$]/.test(node.value) || /^(?:CASE|TERM)\(/i.test(node.value)) return false;
  }
  return true;
}

/** Only cross expressions with known row-local inputs. Dynamic lookups and random predicates are barriers. */
function localExpression(command: Command): boolean {
  const stack: Expression[] = [];
  for (const { value } of command.args) {
    if (!value || typeof value !== "object" || !("kind" in value)) return false;
    stack.push(value as Expression);
  }
  if (!stack.length) return false;
  while (stack.length) {
    const expr = stack.pop()!;
    switch (expr.kind) {
      case "Assignment": stack.push(expr.value); break;
      case "UnaryOp": stack.push(expr.operand); break;
      case "BinaryOp": stack.push(expr.left, expr.right); break;
      case "Literal": if (expr.type === "macro" || expr.type === "subsearch") return false; break;
      case "FieldRef": if (expr.name.includes("*")) return false; break;
      case "FunctionCall":
        if (!["in", "match", "like", "isnull", "isnotnull", "lower", "upper", "len", "if", "coalesce",
          "tonumber", "tostring", "cidrmatch", "true", "false"].includes(expr.name.toLowerCase())) return false;
        for (const arg of expr.args) stack.push(arg);
        break;
      default: return false;
    }
  }
  return true;
}

function knownFilter(stage: TransferStage): boolean {
  if (!stage.readValues.length || stage.missing.some((m) => m.state === "absent")) return false;
  if (stage.canonical === "where") return localExpression(stage.command);
  if (stage.canonical === "regex") return stage.command.args.length > 0;
  if (!stage.command.predicate) return false;
  for (const node of leaves(stage.command.predicate)) {
    if (!node.field || node.field.includes("*") || node.partial || node.kind === "subsearch") return false;
    if (node.value?.includes("`") || node.values?.some((v) => v.includes("`"))) return false;
  }
  return true;
}

/**
 * A predicate can precede an extraction only if all its input versions were already readable.
 * Unbound fields in an open catalog have no reusable version: also check every intervening name.
 * Never look through a reducing/reordering step, an opaque branch or an earlier dependent filter.
 */
export function independentFilter(stages: TransferStage[], at: number): TransferStage | undefined {
  const origin = stages[at]!;
  if (origin.opaque || !origin.writes.length || origin.branches.length || origin.partialReasons?.length) return;
  const names = new Set(origin.writes.map((w) => w.field));
  const versions = new Set(origin.writes.map((w) => w.valueId));
  for (let i = at + 1; i < stages.length; i++) {
    const step = stages[i]!;
    if (step.opaque || step.branches.length || step.order !== "preserve" || step.partialReasons?.length) return;
    if (step.canonical === "where" || step.canonical === "search" || step.canonical === "regex") {
      if (!knownFilter(step)) return;
      for (const input of step.readValues) {
        if (names.has(input.field) || versions.has(input.valueId)) return;
        const prior = origin.before.get(input.field);
        if (prior && prior.valueId !== input.valueId) return;
        if (!prior && origin.knownIn) return;
      }
      return step;
    }
    if (step.cardinality !== "preserve" || step.dropsUnmentioned || step.canonical !== "eval"
      || !localExpression(step.command)) return;
    for (const write of step.writes) {
      names.add(write.field);
      versions.add(write.valueId);
    }
    for (const field of step.dropped) names.add(field);
  }
}
