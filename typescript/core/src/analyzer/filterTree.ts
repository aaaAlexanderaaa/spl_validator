// Role: Project the parsed classic predicate and eval-expression ASTs into editor filter cards.
import { buildRowPrunerStage } from "./filterTreePruners.js";
import type { Expression, Pipeline } from "../ast.js";
import type { InlineComment } from "../preprocess.js";
import { DEFAULT_REGISTRY, type Registry } from "../registry.js";
import { collectExprFields, formatExpr } from "./lineageExtractors.js";
import { attachFilterClauseComments, findStageInlineComment } from "./filterTreeComments.js";
import {
  buildFuncFilterNode, predicateFields, combineFilterNodes, countFilterLeaves, makeInListNode,
  makeNotNode, makePredicateNode, makeWhereTruthyNode,
  type FilterNode, type FilterNodeKind, type FilterStageMode, type FilterStageSummary,
} from "./filterTreeTypes.js";

export type { FilterNode, FilterNodeKind, FilterStageMode, FilterStageSummary };

function expressionTree(expr: Expression, text: string, uid: () => string): FilterNode {
  const render = (e: Expression) => text.slice(e.start.offset, e.end.offset).trim() || formatExpr(e, text);
  const { start, end } = expr;
  if (expr.kind === "BinaryOp") {
    const op = expr.operator.toLowerCase();
    if (op === "and" || op === "or" || op === "xor") {
      const children = [expressionTree(expr.left, text, uid), expressionTree(expr.right, text, uid)];
      if (op === "xor") {
        return {
          id: uid(), kind: "xor", children, start, end, operator: "XOR",
          labelZh: "左右条件恰有一项成立（XOR）", labelEn: "Exactly one side matches (XOR)",
          excludedZh: "左右条件同时成立或同时不成立时剔除",
          excludedEn: "Drops events where both or neither side matches",
        };
      }
      return { ...combineFilterNodes(uid(), op, children), start, end };
    }
    if (/^(?:==?|!=|<>|<=?|>=?|like)$/.test(op)) {
      return makePredicateNode(uid(), render(expr.left), expr.operator, render(expr.right), start, end);
    }
  }
  if (expr.kind === "UnaryOp" && expr.operator.toUpperCase() === "NOT") {
    return { ...makeNotNode(uid(), expressionTree(expr.operand, text, uid), start), end };
  }
  if (expr.kind === "FunctionCall") {
    const args = expr.args.map(render);
    return expr.name.toLowerCase() === "in" && args.length > 1
      ? makeInListNode(uid(), args[0]!, args.slice(1), start, end)
      : buildFuncFilterNode(uid(), expr.name, args, start, end);
  }
  return makeWhereTruthyNode(uid(), render(expr), start, end);
}

function projectSearch(node: FilterNode, uid: () => string): FilterNode {
  // Coordinates and comments on a published view must not mutate the parser's expanded tree.
  return {
    ...node, id: uid(),
    ...(node.values ? { values: [...node.values] } : {}),
    ...(node.children ? { children: node.children.map(ch => projectSearch(ch, uid)) } : {}),
  };
}

export function analyzeFilters(
  pipeline: Pipeline,
  workingSpl: string,
  inlineComments: readonly InlineComment[] = [],
  registry: Registry = DEFAULT_REGISTRY,
): FilterStageSummary[] {
  const summaries: FilterStageSummary[] = [];
  for (const [i, cmd] of pipeline.commands.entries()) {
    const cname = registry.canonicalCommandName(cmd.name);
    const prevEnd = pipeline.commands[i - 1]?.end.offset ?? 0;
    const comment = findStageInlineComment(inlineComments, prevEnd, cmd.start.offset);
    if (["regex", "dedup", "head", "tail"].includes(cname)) {
      const stage = buildRowPrunerStage(i, { ...cmd, name: cname }, workingSpl);
      if (comment) stage.comment = comment;
      summaries.push(stage);
      continue;
    }
    if (cname !== "search" && cname !== "where" && cname !== "tstats") continue;
    const mode = cname === "where" ? "where" : "search";
    const fields = new Set<string>();
    let seq = 0;
    const uid = () => `f${i}-n${++seq}`;
    let root: FilterNode;
    if (mode === "where") {
      const expr = cmd.args[0]?.value as Expression | undefined;
      if (!expr?.kind) continue;
      collectExprFields(expr, fields, workingSpl);
      root = expressionTree(expr, workingSpl, uid);
    } else {
      if (!cmd.predicate) continue;
      root = projectSearch(cmd.predicate, uid);
      for (const field of predicateFields(root)) fields.add(field);
    }
    attachFilterClauseComments(root, cmd.start.offset, inlineComments);
    summaries.push({
      stageIndex: i, command: cmd.name, mode, ...(comment ? { comment } : {}),
      precedenceNoteZh: mode === "search"
        ? "search 布尔优先级：NOT > OR > AND（空格表示 AND）"
        : "where 布尔优先级：NOT > AND > OR > XOR",
      precedenceNoteEn: mode === "search"
        ? "search boolean precedence: NOT > OR > AND (adjacent conditions imply AND)"
        : "where boolean precedence: NOT > AND > OR > XOR",
      conditionCount: countFilterLeaves(root), fieldsReferenced: [...fields].sort(),
      keepSummaryZh: root.labelZh, keepSummaryEn: root.labelEn,
      dropSummaryZh: root.excludedZh, dropSummaryEn: root.excludedEn,
      root, start: cmd.start, end: cmd.end,
    });
  }
  return summaries;
}
