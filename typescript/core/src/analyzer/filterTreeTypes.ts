// Role: Types and row-pruning helpers for Splunk boolean filter tree analysis.
import type { Position } from "../tokens.js";

export type FilterNodeKind =
  | "and"
  | "or"
  | "xor"
  | "not"
  | "predicate"
  | "in_list"
  | "func"
  | "subsearch"
  | "raw";

export interface FilterNode {
  id: string;
  kind: FilterNodeKind;
  field?: string;
  operator?: string;
  value?: string;
  values?: string[];
  labelZh: string;
  labelEn: string;
  excludedZh: string;
  excludedEn: string;
  children?: FilterNode[];
  comment?: string;
  expandedStart?: Position;
  expandedEnd?: Position;
  partial?: boolean;
  start?: Position;
  end?: Position;
}

export type FilterStageMode = "search" | "where" | "regex" | "dedup" | "head" | "tail";

export interface FilterStageSummary {
  stageIndex: number;
  command: string;
  mode: FilterStageMode;
  comment?: string;
  expandedStart?: Position;
  expandedEnd?: Position;
  partial?: boolean;
  precedenceNoteZh: string;
  precedenceNoteEn: string;
  conditionCount: number;
  fieldsReferenced: string[];
  keepSummaryZh: string;
  keepSummaryEn: string;
  dropSummaryZh: string;
  dropSummaryEn: string;
  root: FilterNode;
  start: Position;
  end: Position;
}

const INVERT_OP: Readonly<Record<string, string>> = Object.freeze({
  "=": "!=",
  "==": "!=",
  "!=": "=",
  "<>": "=",
  "<": ">=",
  "<=": ">",
  ">": "<=",
  ">=": "<",
});

export function makeNegatedPredicate(field: string, op: string, val: string): { zh: string; en: string } {
  const inv = INVERT_OP[op];
  if (op === "=" || op === "==") {
    return {
      zh: `过滤掉 ${field} ≠ ${val} 或 ${field} 缺失的事件`,
      en: `Excludes events where ${field} != ${val} or ${field} is missing`,
    };
  }
  if (op === "!=" || op === "<>") {
    return {
      zh: `过滤掉 ${field} = ${val} 的事件（以及缺失 ${field} 的事件）`,
      en: `Excludes events where ${field} = ${val} (or ${field} is missing)`,
    };
  }
  if (inv) {
    return {
      zh: `过滤掉 ${field} ${inv} ${val} 或 ${field} 为空的事件`,
      en: `Excludes events where ${field} ${inv} ${val} or ${field} is null`,
    };
  }
  return {
    zh: `过滤掉不满足 ${field} ${op} ${val} 的事件`,
    en: `Excludes events not matching ${field} ${op} ${val}`,
  };
}

/** Only event fields of the enclosing search count as dependencies. */
export function predicateFields(root?: FilterNode): string[] {
  const fields = new Set<string>();
  const stack = root ? [root] : [];
  while (stack.length) {
    const node = stack.pop()!;
    if (node.kind === "subsearch") continue;
    const children = node.children ?? [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]!);
    const field = node.field;
    if (!field || (node.kind !== "predicate" && node.kind !== "in_list")) continue;
    if (/^(?:(?:_index_)?(?:earliest|latest)|starttime|endtime|timeformat|splunk_federated_provider)$/i.test(field)) continue;
    fields.add(field);
  }
  return [...fields];
}

export function buildFuncFilterNode(
  id: string,
  name: string,
  args: string[],
  start?: Position,
  end?: Position,
): FilterNode {
  const lower = name.toLowerCase();
  const target = args[0] ?? "";
  const sig = `${name}(${args.join(", ")})`;
  if (lower === "isnotnull") {
    return {
      id,
      kind: "func",
      field: target,
      operator: "isnotnull",
      labelZh: `${target} 不为空`,
      labelEn: `${target} is not null`,
      excludedZh: `过滤掉 ${target} 为空或缺失的事件`,
      excludedEn: `Excludes events where ${target} is null or missing`,
      start,
      end,
    };
  }
  if (lower === "isnull") {
    return {
      id,
      kind: "func",
      field: target,
      operator: "isnull",
      labelZh: `${target} 为空或缺失`,
      labelEn: `${target} is null`,
      excludedZh: `过滤掉 ${target} 已有值的事件`,
      excludedEn: `Excludes events where ${target} has a value`,
      start,
      end,
    };
  }
  if (lower === "true" && args.length === 0) {
    return {
      id,
      kind: "func",
      operator: "true",
      labelZh: "恒为真（true() · 保留全部事件）",
      labelEn: "Always true (retains all events)",
      excludedZh: "不会过滤掉任何事件",
      excludedEn: "Drops no events",
      start,
      end,
    };
  }
  if (lower === "false" && args.length === 0) {
    return {
      id,
      kind: "func",
      operator: "false",
      labelZh: "恒为假（false() · 不保留任何事件）",
      labelEn: "Always false (retains no events)",
      excludedZh: "过滤掉全部事件",
      excludedEn: "Drops all events",
      start,
      end,
    };
  }
  if (lower === "like" && args.length >= 2) {
    return {
      id,
      kind: "func",
      field: target,
      operator: "like",
      value: args[1],
      labelZh: `${target} 匹配通配模式 ${args[1]}`,
      labelEn: `${target} matches pattern ${args[1]}`,
      excludedZh: `过滤掉 ${target} 不匹配 ${args[1]} 或为空的事件`,
      excludedEn: `Excludes events where ${target} does not match ${args[1]}`,
      start,
      end,
    };
  }
  if (lower === "match" && args.length >= 2) {
    return {
      id,
      kind: "func",
      field: target,
      operator: "match",
      value: args[1],
      labelZh: `${target} 匹配正则 ${args[1]}`,
      labelEn: `${target} matches regex ${args[1]}`,
      excludedZh: `过滤掉 ${target} 不匹配正则 ${args[1]} 或为空的事件`,
      excludedEn: `Excludes events where ${target} does not match regex ${args[1]}`,
      start,
      end,
    };
  }
  if (lower === "cidrmatch" && args.length >= 2) {
    return {
      id,
      kind: "func",
      field: args[1],
      operator: "cidrmatch",
      value: target,
      labelZh: `${args[1]} 属于网段 ${target}`,
      labelEn: `${args[1]} is inside CIDR ${target}`,
      excludedZh: `过滤掉 ${args[1]} 不在网段 ${target} 内的事件`,
      excludedEn: `Excludes events where ${args[1]} is outside CIDR ${target}`,
      start,
      end,
    };
  }
  return {
    id,
    kind: "func",
    field: target || undefined,
    operator: lower,
    value: args[1],
    labelZh: `满足 ${sig}`,
    labelEn: `Matches ${sig}`,
    excludedZh: `过滤掉不满足 ${sig} 的事件`,
    excludedEn: `Excludes events failing ${sig}`,
    start,
    end,
  };
}

export function combineFilterNodes(id: string, kind: "and" | "or", items: FilterNode[]): FilterNode {
  if (items.length === 1) return items[0]!;
  const flat: FilterNode[] = [];
  for (const item of items) {
    if (item.kind === kind && item.children) flat.push(...item.children);
    else flat.push(item);
  }
  const n = flat.length;
  return {
    id,
    kind,
    labelZh: kind === "and" ? `同时满足全部 ${n} 项（AND）` : `满足以下任意 1 项（OR · ${n} 项）`,
    labelEn: kind === "and" ? `All ${n} conditions must match (AND)` : `Any of ${n} conditions matches (OR)`,
    excludedZh:
      kind === "and"
        ? `只要有任意 1 项不满足，该事件即被过滤掉`
        : `全部 ${n} 项条件都不满足时，该事件才会被过滤掉`,
    excludedEn:
      kind === "and"
        ? `Drops any event failing at least 1 of these ${n} conditions`
        : `Drops events only when all ${n} conditions fail`,
    children: flat,
    start: flat[0]?.start,
    end: flat[flat.length - 1]?.end,
  };
}

export function countFilterLeaves(node: FilterNode): number {
  return node.children?.length ? node.children.reduce((acc, ch) => acc + countFilterLeaves(ch), 0) : 1;
}

export function makePredicateNode(
  id: string,
  field: string,
  operator: string,
  value: string,
  start?: Position,
  end?: Position,
): FilterNode {
  const neg = makeNegatedPredicate(field, operator, value);
  return {
    id,
    kind: "predicate",
    field,
    operator,
    value,
    labelZh: `${field} ${operator} ${value}`,
    labelEn: `${field} ${operator} ${value}`,
    excludedZh: neg.zh,
    excludedEn: neg.en,
    start,
    end,
  };
}

export function makeInListNode(
  id: string,
  field: string,
  values: string[],
  start?: Position,
  end?: Position,
): FilterNode {
  return {
    id,
    kind: "in_list",
    field,
    operator: "IN",
    values,
    labelZh: `${field} 属于 {${values.join(", ")}}`,
    labelEn: `${field} IN (${values.join(", ")})`,
    excludedZh: `过滤掉 ${field} 不在 {${values.join(", ")}} 范围内的事件`,
    excludedEn: `Excludes events where ${field} is not in (${values.join(", ")})`,
    start,
    end,
  };
}

export function makeNotNode(id: string, inner: FilterNode, start?: Position): FilterNode {
  return {
    id,
    kind: "not",
    labelZh: `排除（NOT）：${inner.labelZh}`,
    labelEn: `Exclude (NOT): ${inner.labelEn}`,
    excludedZh: `命中「${inner.labelZh}」的事件会被直接过滤掉`,
    excludedEn: `Drops events matching: ${inner.labelEn}`,
    children: [inner],
    start,
    end: inner.end,
  };
}

export function makeWhereTruthyNode(id: string, text: string, start?: Position, end?: Position): FilterNode {
  return {
    id,
    kind: "predicate",
    field: text,
    labelZh: `${text} 为真（非 0 / 非空）`,
    labelEn: `${text} evaluates to true`,
    excludedZh: `过滤掉 ${text} 为假、0 或空的事件`,
    excludedEn: `Excludes events where ${text} is false, 0, or null`,
    start,
    end,
  };
}

export function makeRawTermNode(id: string, text: string, start?: Position, end?: Position): FilterNode {
  if (text.trim() === "*") {
    return {
      id,
      kind: "raw",
      value: "*",
      labelZh: "匹配全部事件（* · 不过滤）",
      labelEn: "Matches all events (* · pass-through)",
      excludedZh: "不会过滤掉任何事件",
      excludedEn: "Drops no events",
      start,
      end,
    };
  }
  return {
    id,
    kind: "raw",
    value: text,
    labelZh: `包含关键词 ${text}`,
    labelEn: `Matches term ${text}`,
    excludedZh: `过滤掉原文中不包含 ${text} 的事件`,
    excludedEn: `Excludes events not matching ${text}`,
    start,
    end,
  };
}

export function makeSubsearchNode(id: string, joined: string, start?: Position, end?: Position): FilterNode {
  const preview = joined.slice(0, 60);
  return {
    id,
    kind: "subsearch",
    value: preview,
    labelZh: `子搜索过滤 [${preview}${joined.length > 60 ? "…" : ""}]`,
    labelEn: `Subsearch filter [${preview}${joined.length > 60 ? "…" : ""}]`,
    excludedZh: "未命中子搜索返回集合的事件会被过滤掉",
    excludedEn: "Excludes events not matching the subsearch result set",
    start,
    end,
  };
}

export function remapFilterNodeOffsets(
  node: FilterNode,
  remap: (offset: number, isEnd: boolean) => Position,
): void {
  node.expandedStart = node.start;
  node.expandedEnd = node.end;
  if (node.start) node.start = remap(node.start.offset, false);
  if (node.end) node.end = remap(node.end.offset, true);
  if (node.children) {
    for (const ch of node.children) remapFilterNodeOffsets(ch, remap);
  }
}
