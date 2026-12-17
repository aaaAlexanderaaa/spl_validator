// Role: Deterministic De Morgan boolean inverter, intact compound NOT Keep-mode builder, unified all-stage filter overview model, and 3-valued truth evaluator.
import type { FilterNode, FilterStageMode, FilterStageSummary, Locale } from "@spl-validator/core";

export type TriBool = true | false | null;

export interface DisplayFilterNode {
  id: string;
  /** Original leaf ID in the source AST (used to share interactive truth toggles across Keep/Drop modes). */
  sourceId: string;
  kind: "and" | "or" | "xor" | "not" | "leaf";
  negated?: boolean;
  field?: string;
  operator?: string;
  value?: string;
  values?: string[];
  comment?: string;
  exprText: string;
  hintZh?: string;
  hintEn?: string;
  tags: Array<{ kind: "warn" | "info" | "ok" | "not"; zh: string; en: string }>;
  isPassThrough?: boolean;
  children?: DisplayFilterNode[];
  startOffset: number;
  endOffset: number;
}

export interface UnifiedOverviewItem {
  stageIndex: number;
  line: number;
  command: string;
  mode: FilterStageMode;
  comment?: string;
  node: DisplayFilterNode;
}

export interface UnifiedFilterOverview {
  scope: UnifiedOverviewItem[];
  matches: UnifiedOverviewItem[];
  exclusions: UnifiedOverviewItem[];
  pruners: UnifiedOverviewItem[];
  totalStages: number;
  activeStageCount: number;
}

const SCOPE_FIELDS = new Set(["index", "sourcetype", "source", "host", "name", "eventtype"]);

const INVERT_OP: Record<string, string> = {
  "=": "!=",
  "==": "!=",
  "!=": "==",
  "<>": "==",
  "<": ">=",
  "<=": ">",
  ">": "<=",
  ">=": "<",
};

export function isPassThroughFilter(node: FilterNode): boolean {
  return (node.kind === "raw" && node.value?.trim() === "*") || (node.kind === "func" && node.operator === "true");
}

export function hasMixedPrecedence(node: FilterNode): boolean {
  if ((node.kind === "and" || node.kind === "or" || node.kind === "xor") && node.children?.length) {
    if (node.children.some(c => c.kind !== node.kind && ["and", "or", "xor"].includes(c.kind))) return true;
    return node.children.some(hasMixedPrecedence);
  }
  if (node.kind === "not" && node.children?.[0]) return hasMixedPrecedence(node.children[0]);
  return false;
}

function leafTags(node: FilterNode, mode: FilterStageMode, negated: boolean): DisplayFilterNode["tags"] {
  const tags: DisplayFilterNode["tags"] = [];
  if (isPassThroughFilter(node)) {
    tags.push({ kind: "ok", zh: "全放行", en: "pass-through" });
    return tags;
  }
  if (mode === "search" && !negated && (node.operator === "!=" || node.operator === "<>")) {
    tags.push({ kind: "warn", zh: "!= 隐含字段非空", en: "!= requires non-null" });
  }
  if (node.kind === "subsearch") {
    tags.push({ kind: "info", zh: "子搜索集合", en: "subsearch" });
  }
  if (node.value && /^\*.*\*$/.test(node.value.replace(/^"|"$/g, "")) && node.value.length > 2) {
    tags.push({ kind: "warn", zh: "双侧通配符", en: "leading wildcard" });
  }
  return tags;
}

function formatInSummary(field: string, values: string[], neg: boolean, isZh: boolean): string {
  const op = neg ? "NOT IN" : "IN";
  if (values.length <= 4) return `${field} ${op} (${values.join(", ")})`;
  const head = values.slice(0, 3).join(", ");
  return isZh ? `${field} ${op} (${head}, … 共 ${values.length} 项)` : `${field} ${op} (${head}, … ${values.length} items)`;
}

function formatLeafExpr(
  node: FilterNode,
  negated: boolean,
  polarity: "keep" | "drop",
  mode: FilterStageMode,
  isZh: boolean,
): { expr: string; hintZh?: string; hintEn?: string } {
  if (isPassThroughFilter(node)) {
    return negated
      ? { expr: isZh ? "无事件被过滤（* 全放行）" : "No events dropped (*)", hintZh: "当前阶段仅透传", hintEn: "Pass-through stage" }
      : { expr: "* (全部事件)", hintZh: "不剔除任何事件", hintEn: "Retains all events" };
  }
  if (node.kind === "in_list" && node.field) {
    const vals = node.values ?? [];
    if (polarity === "keep" && negated) {
      return {
        expr: formatInSummary(node.field, vals, true, isZh),
        hintZh: mode === "search" ? `命中集合即排除；${node.field} 缺失时保留` : "命中集合即排除",
        hintEn: mode === "search" ? `Excluded if in set; missing ${node.field} kept` : "Excluded if in set",
      };
    }
    return negated
      ? { expr: formatInSummary(node.field, vals, true, isZh), hintZh: `${node.field} 不在集合内或缺失`, hintEn: `${node.field} not in set or missing` }
      : { expr: formatInSummary(node.field, vals, false, isZh) };
  }
  if (polarity === "keep" && negated) {
    const pos = formatLeafExpr(node, false, "keep", mode, isZh);
    const keepNullHint =
      mode === "search" && node.field
        ? { zh: `命中即排除；${node.field} 缺失时保留`, en: `Excluded if matched; missing ${node.field} is kept` }
        : { zh: "命中此条件即被排除", en: "Events matching this are excluded" };
    return {
      expr: pos.expr,
      hintZh: pos.hintZh ? `${pos.hintZh}（${keepNullHint.zh}）` : keepNullHint.zh,
      hintEn: pos.hintEn ? `${pos.hintEn} (${keepNullHint.en})` : keepNullHint.en,
    };
  }
  if (mode === "regex" && node.kind === "predicate" && node.field) {
    const op = (node.operator === "!=") !== negated ? "!=" : "=";
    return { expr: `regex ${node.field} ${op} ${node.value ?? ""}` };
  }
  if (node.kind === "predicate" && node.field && node.operator) {
    if (!negated) return { expr: `${node.field} ${node.operator} ${node.value ?? ""}`.trim() };
    const inv = INVERT_OP[node.operator];
    if (inv) {
      const expr = `${node.field} ${inv} ${node.value ?? ""}`.trim();
      const missingNote =
        node.operator === "!=" || node.operator === "<>"
          ? { zh: `或 ${node.field} 缺失`, en: `or ${node.field} missing` }
          : { zh: `或 ${node.field} 为空/缺失`, en: `or ${node.field} null/missing` };
      return { expr, hintZh: missingNote.zh, hintEn: missingNote.en };
    }
    return { expr: `NOT (${node.field} ${node.operator} ${node.value ?? ""})`.trim() };
  }
  if (node.kind === "func") {
    const op = node.operator ?? "";
    const f = node.field ?? "";
    if (op === "isnotnull") {
      return negated
        ? { expr: `isnull(${f})`, hintZh: `${f} 为空或缺失`, hintEn: `${f} is null or missing` }
        : { expr: `isnotnull(${f})`, hintZh: `${f} 不为空`, hintEn: `${f} is not null` };
    }
    if (op === "isnull") {
      return negated
        ? { expr: `isnotnull(${f})`, hintZh: `${f} 已有值`, hintEn: `${f} is present` }
        : { expr: `isnull(${f})`, hintZh: `${f} 为空或缺失`, hintEn: `${f} is null` };
    }
    if (op === "cidrmatch" && node.value && f) {
      return negated
        ? { expr: `NOT cidrmatch(${node.value}, ${f})`, hintZh: `${f} 不在网段 ${node.value}`, hintEn: `${f} outside ${node.value}` }
        : { expr: `cidrmatch(${node.value}, ${f})`, hintZh: `${f} 属于网段 ${node.value}`, hintEn: `${f} inside ${node.value}` };
    }
    if (op === "match" && node.value && f) {
      return negated
        ? { expr: `NOT match(${f}, ${node.value})`, hintZh: `${f} 不匹配正则`, hintEn: `${f} does not match regex` }
        : { expr: `match(${f}, ${node.value})`, hintZh: `${f} 匹配正则`, hintEn: `${f} matches regex` };
    }
    const base = isZh ? node.labelZh : node.labelEn;
    return negated ? { expr: `NOT (${base})` } : { expr: base };
  }
  if (node.kind === "subsearch") {
    const s = `[ ${node.value ?? "subsearch"} ]`;
    return negated ? { expr: `NOT ${s}`, hintZh: "未命中子搜索返回集", hintEn: "Outside subsearch results" } : { expr: s };
  }
  const raw = node.value || (isZh ? node.labelZh : node.labelEn);
  return negated ? { expr: `NOT ${raw}` } : { expr: raw };
}

/**
 * Convert FilterNode AST into a clean, single-polarity DisplayFilterNode tree.
 * - `polarity = "keep"`: preserves compound `NOT (A AND B)` / `NOT (A OR B)` exclusions intact without De Morgan mangling.
 * - `polarity = "drop"`: exact De Morgan dual (AND <-> OR, NOT cancels, predicates invert).
 */
export function buildDisplayFilterTree(
  node: FilterNode,
  mode: FilterStageMode,
  polarity: "keep" | "drop",
  locale: Locale,
): DisplayFilterNode {
  const isZh = locale === "zh-CN";
  const invert = polarity === "drop";

  const walk = (n: FilterNode, neg: boolean, inheritedComment?: string): DisplayFilterNode => {
    const startOffset = n.start?.offset ?? -1;
    const endOffset = n.end?.offset ?? -1;
    const comment = n.comment ?? inheritedComment;

    if (n.kind === "not" && n.children?.[0]) {
      const inner = n.children[0];
      // Eliminate double negation in both modes
      if (neg) return walk(inner, false, comment);
      // In Keep mode, keep compound NOT (A AND B) / NOT (A OR B) intact as a rose exclusion box!
      if (polarity === "keep" && (inner.kind === "and" || inner.kind === "or" || inner.kind === "xor") && inner.children?.length) {
        const innerTree = walk(inner, false);
        return {
          id: `${polarity}-${n.id}`,
          sourceId: n.id,
          kind: "not",
          negated: true,
          ...(comment ? { comment } : {}),
          exprText: "NOT",
          tags: [],
          children: [innerTree],
          startOffset,
          endOffset,
        };
      }
      return walk(inner, true, comment);
    }

    if (n.kind === "xor" && n.children?.length) {
      // NOT (a XOR b) must not be flattened into OR or distributed to both operands.
      const xor: DisplayFilterNode = {
        id: `${polarity}-${n.id}`, sourceId: n.id, kind: "xor", comment, exprText: "XOR",
        tags: [], children: n.children.map(child => walk(child, false)), startOffset, endOffset,
      };
      return neg ? {
        id: `${xor.id}-not`, sourceId: n.id, kind: "not", negated: true, exprText: "NOT",
        tags: [], children: [xor], startOffset, endOffset,
      } : xor;
    }

    if ((n.kind === "and" || n.kind === "or") && n.children?.length) {
      const effectiveKind: "and" | "or" = neg ? (n.kind === "and" ? "or" : "and") : n.kind;
      const children = n.children.map((ch) => walk(ch, neg));
      const flat: DisplayFilterNode[] = [];
      for (const ch of children) {
        if (ch.kind === effectiveKind && ch.children && !ch.comment) flat.push(...ch.children);
        else flat.push(ch);
      }
      return {
        id: `${polarity}-${n.id}`,
        sourceId: n.id,
        kind: effectiveKind,
        ...(comment ? { comment } : {}),
        exprText: effectiveKind.toUpperCase(),
        tags: [],
        children: flat,
        startOffset,
        endOffset,
      };
    }

    const fmt = formatLeafExpr(n, neg, polarity, mode, isZh);
    return {
      id: `${polarity}-${n.id}`,
      sourceId: n.id,
      kind: "leaf",
      negated: neg,
      field: n.field,
      operator: n.operator,
      value: n.value,
      values: n.values,
      ...(comment ? { comment } : {}),
      exprText: fmt.expr,
      hintZh: fmt.hintZh,
      hintEn: fmt.hintEn,
      tags: leafTags(n, mode, neg),
      isPassThrough: isPassThroughFilter(n),
      startOffset,
      endOffset,
    };
  };

  return walk(node, invert);
}

/**
 * Merge ALL filter stages across the query into one unified zero-click overview:
 *   1. Scope (index / sourcetype / source / host / name / eventtype)
 *   2. Must Match (positive rules across search / where / regex)
 *   3. Exclusions (all NOT / NOT IN / where !(...) / regex != across all stages)
 *   4. Pruners (dedup / head / tail)
 */
export function buildUnifiedFilterOverview(
  filterStages: readonly FilterStageSummary[],
  locale: Locale,
): UnifiedFilterOverview {
  const scope: UnifiedOverviewItem[] = [];
  const matches: UnifiedOverviewItem[] = [];
  const exclusions: UnifiedOverviewItem[] = [];
  const pruners: UnifiedOverviewItem[] = [];
  let activeStageCount = 0;

  for (const stage of filterStages) {
    if (isPassThroughFilter(stage.root)) continue;
    activeStageCount += 1;
    const tree = buildDisplayFilterTree(stage.root, stage.mode, "keep", locale);

    if (stage.mode === "dedup" || stage.mode === "head" || stage.mode === "tail") {
      pruners.push({
        stageIndex: stage.stageIndex,
        line: stage.start.line,
        command: stage.command,
        mode: stage.mode,
        comment: stage.comment ?? tree.comment,
        node: tree,
      });
      continue;
    }

    const topClauses = tree.kind === "and" && tree.children?.length ? tree.children : [tree];
    let stageCommentUsed = false;

    for (const ch of topClauses) {
      const comment = ch.comment ?? (!stageCommentUsed ? stage.comment : undefined);
      if (!ch.comment && !stageCommentUsed && stage.comment) stageCommentUsed = true;
      const item: UnifiedOverviewItem = {
        stageIndex: stage.stageIndex,
        line: stage.start.line,
        command: stage.command,
        mode: stage.mode,
        ...(comment ? { comment } : {}),
        node: ch,
      };

      const isScopeLeaf =
        stage.stageIndex === 0 &&
        stage.mode === "search" &&
        ch.kind === "leaf" &&
        !ch.negated &&
        ch.field &&
        SCOPE_FIELDS.has(ch.field.toLowerCase()) &&
        (ch.operator === "=" || ch.operator === "==" || ch.values?.length);

      const isExclusion =
        ch.kind === "not" ||
        (ch.kind === "leaf" && ch.negated) ||
        (stage.mode === "regex" && ch.operator === "!=");

      if (isScopeLeaf) scope.push(item);
      else if (isExclusion) exclusions.push(item);
      else matches.push(item);
    }
  }

  return {
    scope,
    matches,
    exclusions,
    pruners,
    totalStages: filterStages.length,
    activeStageCount,
  };
}

/**
 * Format an unambiguous single-line formula with explicit parentheses from a DisplayFilterNode tree.
 */
export function formatDisplayFormula(node: DisplayFilterNode, parentOp?: "and" | "or" | "xor" | "not"): string {
  if (node.kind === "leaf") {
    if (
      node.negated &&
      !node.exprText.startsWith("NOT ") &&
      !node.exprText.includes(" NOT IN ") &&
      !node.exprText.includes("!=") &&
      !node.exprText.includes("<") &&
      !node.exprText.includes(">") &&
      !node.exprText.startsWith("isnull(") &&
      !node.exprText.startsWith("isnotnull(")
    ) {
      return `NOT ${node.exprText}`;
    }
    return node.exprText;
  }
  if (node.kind === "not") {
    const inner = node.children?.[0];
    if (!inner) return "NOT ()";
    return `NOT (${formatDisplayFormula(inner, "not")})`;
  }
  if (node.kind === "and" || node.kind === "or" || node.kind === "xor") {
    const joiner = " " + node.kind.toUpperCase() + " ";
    const inner = (node.children ?? []).map((c) => formatDisplayFormula(c, node.kind as "and" | "or" | "xor")).join(joiner);
    return parentOp && parentOp !== node.kind && parentOp !== "not" ? `(${inner})` : inner;
  }
  return node.exprText;
}

/**
 * Exact 3-valued Kleene boolean evaluator on the DisplayFilterNode tree.
 */
export function evaluateFilterTree(
  root: DisplayFilterNode,
  sourceStates: ReadonlyMap<string, TriBool>,
  polarity: "keep" | "drop",
): { rootValue: TriBool; nodeValues: Map<string, TriBool> } {
  const nodeValues = new Map<string, TriBool>();

  const evalNode = (n: DisplayFilterNode): TriBool => {
    if (n.kind === "leaf") {
      if (n.isPassThrough) {
        const v: TriBool = polarity === "keep" ? true : false;
        nodeValues.set(n.id, v);
        return v;
      }
      const raw = sourceStates.get(n.sourceId) ?? null;
      const v: TriBool = raw === null ? null : n.negated ? !raw : raw;
      nodeValues.set(n.id, v);
      return v;
    }

    if (n.kind === "not") {
      const inner = n.children?.[0];
      const innerVal = inner ? evalNode(inner) : null;
      const out: TriBool = innerVal === null ? null : !innerVal;
      nodeValues.set(n.id, out);
      return out;
    }

    const childVals = (n.children ?? []).map(evalNode);
    let out: TriBool = null;
    if (n.kind === "and") {
      if (childVals.includes(false)) out = false;
      else if (childVals.length > 0 && childVals.every((v) => v === true)) out = true;
    } else if (n.kind === "xor") {
      if (childVals.length === 2 && !childVals.includes(null)) out = childVals[0] !== childVals[1];
    } else if (n.kind === "or") {
      if (childVals.includes(true)) out = true;
      else if (childVals.length > 0 && childVals.every((v) => v === false)) out = false;
    }
    nodeValues.set(n.id, out);
    return out;
  };

  const rootValue = evalNode(root);
  return { rootValue, nodeValues };
}

export function collectLeafSourceIds(node: DisplayFilterNode, out: string[] = []): string[] {
  if (node.kind === "leaf") {
    if (!node.isPassThrough && !out.includes(node.sourceId)) out.push(node.sourceId);
  } else {
    for (const ch of node.children ?? []) collectLeafSourceIds(ch, out);
  }
  return out;
}
