// Role: Shared types and deterministic filter-gate/chip helpers for the spatial SPL topology model.
import type {
  FilterNode,
  FilterStageSummary,
  JsonSchemaNode,
  Locale,
  MacroExpansionRecord,
  StageLineage,
} from "@spl-validator/core";
import type { FieldLineageIndex } from "./topologyLineage.js";

export type TopologyTheme =
  | "source"
  | "rename"
  | "eval"
  | "filter"
  | "stats"
  | "table"
  | "join"
  | "utility"
  | "error";

export type FieldHealth = "normal" | "unregistered" | "dropped";

export interface FieldChipData {
  field: string;
  role: "in" | "out" | "key" | "drop";
  prefix?: string;
  health: FieldHealth;
  dropHint?: string;
}

export interface FieldMappingRow {
  valueId?: string;
  assignmentIndex?: number;
  origStart?: number;
  origEnd?: number;
  origLine?: number;
  inputs: FieldChipData[];
  output: FieldChipData;
  exprShort?: string;
  exprFull?: string;
  jsonPreview?: string;
  jsonPreviewCompact?: string;
  jsonSchema?: JsonSchemaNode;
}

export interface EvalBranchItem {
  valueId?: string;
  assignmentIndex?: number;
  id: string;
  stageIndex: number;
  targetField: string;
  inputs: FieldChipData[];
  exprShort: string;
  exprFull: string;
  jsonPreview?: string;
  jsonPreviewCompact?: string;
  jsonSchema?: JsonSchemaNode;
  origStart: number;
  origEnd: number;
  origLine: number;
  layer: number;
}

export interface GateLeaf {
  id: string;
  text: string;
  fullText?: string;
  field?: string;
  negated?: boolean;
  implicitNotNull?: boolean;
  isSubsearch?: boolean;
  inCount?: number;
  comment?: string;
  origStart?: number;
  origEnd?: number;
}

export interface GateClauseGroup {
  id: string;
  op: "single" | "or" | "and" | "not" | "not_and" | "not_or";
  comment?: string;
  items: GateLeaf[];
}

export interface StageMacroBadge {
  rawCall: string;
  macroName: string;
  definition: string | null;
  status: MacroExpansionRecord["status"];
}

export interface TributaryInfo {
  kind: "join" | "subsearch" | "append";
  label: string;
  joinType?: string;
  joinKeys: FieldChipData[];
  innerCommands: string[];
  snippet: string;
}

export interface TopologyRow {
  id: string;
  kind: "source" | "eval_dag" | "filter_gate" | "transform" | "stats" | "projection" | "tributary" | "compact";
  theme: TopologyTheme;
  primaryStageIndex: number;
  memberStages: number[];
  command: string;
  canonicalCommand: string;
  subtitle: string;
  origStart: number;
  origEnd: number;
  origLine: number;
  macro?: StageMacroBadge;
  errors: number;
  warnings: number;
  optimizations: number;
  isFolded: boolean;
  foldGroupId?: string;
  inputs: FieldChipData[];
  outputs: FieldChipData[];
  mappings: FieldMappingRow[];
  evalLayers?: EvalBranchItem[][];
  filterStage?: FilterStageSummary;
  gateGroups?: GateClauseGroup[];
  gateMode?: "search" | "where" | "regex";
  granularityShift?: string;
  byKeys?: FieldChipData[];
  droppedFields?: string[];
  tributary?: TributaryInfo;
  compactDetail?: string;
}

export interface TopologyGraph {
  rows: TopologyRow[];
  lineageIndex: FieldLineageIndex;
  stageCount: number;
  finalFields: string[];
  hasMacros: boolean;
}

export interface TopologyBuildOptions {
  locale?: Locale;
  foldAdjacent?: boolean;
  expandedGroupIds?: ReadonlySet<string>;
}

export const COMPACT_CMDS = new Set([
  "bin", "bucket", "sort", "dedup", "head", "tail", "convert", "fillnull",
  "filldown", "mvexpand", "mvcombine", "reverse", "abstract", "fieldformat",
]);
export const STATS_CMDS = new Set([
  "stats", "eventstats", "streamstats", "chart", "timechart", "top", "rare", "sistats", "geostats", "transaction",
]);
export const RENAME_LIKE_CMDS = new Set([
  "rename", "rex", "spath", "xmlkv", "kv", "xpath", "replace", "makemv", "nomv", "strcat",
]);
export const TRIBUTARY_CMDS = new Set(["join", "append", "appendcols", "appendpipe", "union"]);

export function clipText(s: string, max: number): string {
  const clean = s.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function classifyTheme(
  canonical: string,
  stageIdx: number,
  category: StageLineage["category"],
  hasErr: boolean,
): TopologyTheme {
  if (hasErr) return "error";
  if (stageIdx === 0 && category === "generating") return "source";
  if (TRIBUTARY_CMDS.has(canonical) || canonical === "lookup" || canonical === "iplocation") return "join";
  if (STATS_CMDS.has(canonical)) return "stats";
  if (canonical === "table" || canonical === "fields") return "table";
  if (canonical === "where" || canonical === "search" || canonical === "regex") return "filter";
  if (canonical === "eval" || canonical === "foreach") return "eval";
  if (RENAME_LIKE_CMDS.has(canonical)) return "rename";
  return "utility";
}

export function makeFieldChip(
  field: string,
  role: FieldChipData["role"],
  stageIdx: number,
  idx: FieldLineageIndex,
  prefix?: string,
): FieldChipData {
  const broken = idx.brokenByStage.get(stageIdx)?.get(field);
  if (broken && role === "in") {
    return {
      field,
      role,
      prefix,
      health: "dropped",
      dropHint:
        broken.droppedByStage !== undefined
          ? `#${broken.droppedByStage + 1} ${broken.droppedByCommand ?? ""}`.trim()
          : undefined,
    };
  }
  const unreg = idx.unregisteredByStage.get(stageIdx)?.has(field);
  if (unreg && role === "in") {
    return { field, role, prefix, health: "unregistered" };
  }
  return { field, role, prefix, health: "normal" };
}

function formatFuncExpr(node: FilterNode, isZh: boolean): string {
  const op = node.operator ?? "";
  const f = node.field ?? "";
  if (op === "match" && f && node.value) return `match(${f}, ${node.value})`;
  if (op === "like" && f && node.value) return `like(${f}, ${node.value})`;
  if (op === "cidrmatch" && f && node.value) return `cidrmatch(${node.value}, ${f})`;
  if ((op === "isnotnull" || op === "isnull") && f) return `${op}(${f})`;
  return isZh ? node.labelZh : node.labelEn;
}

function renderFilterInlineExpr(node: FilterNode, isZh: boolean): string {
  if (["and", "or", "xor"].includes(node.kind) && node.children?.length) {
    const parts = node.children.map(c => renderFilterInlineExpr(c, isZh));
    return "(" + parts.join(" " + node.kind.toUpperCase() + " ") + ")";
  }
  if (node.kind === "not" && node.children?.[0]) {
    return `NOT ${renderFilterInlineExpr(node.children[0], isZh)}`;
  }
  if (node.kind === "in_list" && node.field) {
    const len = node.values?.length ?? 0;
    if (len > 3) return `${node.field} IN (${len} ${isZh ? "项" : "items"})`;
    return `${node.field} IN (${(node.values ?? []).join(", ")})`;
  }
  if (node.kind === "predicate" && node.field && node.operator) {
    return `${node.field} ${node.operator} ${node.value ?? ""}`.trim();
  }
  if (node.kind === "func") return formatFuncExpr(node, isZh);
  return node.value || (isZh ? node.labelZh : node.labelEn);
}

function formatFilterLeaf(node: FilterNode, mode: "search" | "where" | "regex", seq: { n: number }, isZh: boolean): GateLeaf {
  seq.n += 1;
  const comment = node.comment;
  if (node.kind === "subsearch") {
    return {
      id: `gl-${seq.n}`,
      text: clipText(node.value ?? "[ subsearch ]", 46),
      isSubsearch: true,
      ...(comment ? { comment } : {}),
      origStart: node.start?.offset,
      origEnd: node.end?.offset,
    };
  }
  if (node.kind === "and" || node.kind === "or" || node.kind === "xor") {
    const firstField = node.children?.find((c) => c.field)?.field;
    const full = renderFilterInlineExpr(node, isZh);
    return {
      id: `gl-${seq.n}`,
      text: clipText(full, 62),
      fullText: full,
      field: firstField,
      ...(comment ? { comment } : {}),
      origStart: node.start?.offset,
      origEnd: node.end?.offset,
    };
  }
  if (node.kind === "in_list" && node.field) {
    const vals = node.values ?? [];
    const text =
      vals.length > 4
        ? `${node.field} IN (${vals.length} ${isZh ? "项" : "items"})`
        : clipText(`${node.field} IN (${vals.join(", ")})`, 56);
    return {
      id: `gl-${seq.n}`,
      text,
      fullText: `${node.field} IN (${vals.slice(0, 8).join(", ")}${vals.length > 8 ? `, … (${vals.length})` : ""})`,
      field: node.field,
      inCount: vals.length,
      ...(comment ? { comment } : {}),
      origStart: node.start?.offset,
      origEnd: node.end?.offset,
    };
  }
  if (node.kind === "predicate" && node.field && node.operator) {
    const full = `${node.field} ${node.operator} ${node.value ?? ""}`.trim();
    return {
      id: `gl-${seq.n}`,
      text: clipText(full, 52),
      fullText: full,
      field: node.field,
      implicitNotNull: mode === "search" && (node.operator === "!=" || node.operator === "<>"),
      ...(comment ? { comment } : {}),
      origStart: node.start?.offset,
      origEnd: node.end?.offset,
    };
  }
  if (node.kind === "not" && node.children?.[0]) {
    const inner = formatFilterLeaf(node.children[0], mode, seq, isZh);
    return { ...inner, negated: true, ...(comment ? { comment } : {}) };
  }
  if (node.kind === "func") {
    const full = formatFuncExpr(node, isZh);
    return {
      id: `gl-${seq.n}`,
      text: clipText(full, 54),
      fullText: full,
      field: node.field,
      ...(comment ? { comment } : {}),
      origStart: node.start?.offset,
      origEnd: node.end?.offset,
    };
  }
  const full = node.value || (isZh ? node.labelZh : node.labelEn);
  return {
    id: `gl-${seq.n}`,
    text: clipText(full, 52),
    fullText: full,
    field: node.field,
    ...(comment ? { comment } : {}),
    origStart: node.start?.offset,
    origEnd: node.end?.offset,
  };
}

export function buildGateGroups(
  root: FilterNode,
  mode: "search" | "where" | "regex",
  locale: Locale = "zh-CN",
): GateClauseGroup[] {
  const isZh = locale === "zh-CN";
  const seq = { n: 0 };
  const toGroup = (node: FilterNode): GateClauseGroup => {
    seq.n += 1;
    const comment = node.comment;
    if (node.kind === "or" && node.children?.length) {
      return { id: `gg-${seq.n}`, op: "or", ...(comment ? { comment } : {}), items: node.children.map((ch) => formatFilterLeaf(ch, mode, seq, isZh)) };
    }
    if (node.kind === "not" && node.children?.[0]) {
      const ch = node.children[0];
      if (ch.kind === "and" && ch.children?.length) {
        return {
          id: `gg-${seq.n}`,
          op: "not_and",
          ...(comment ? { comment } : {}),
          items: ch.children.map((c) => formatFilterLeaf(c, mode, seq, isZh)),
        };
      }
      if (ch.kind === "or" && ch.children?.length) {
        return {
          id: `gg-${seq.n}`,
          op: "not_or",
          ...(comment ? { comment } : {}),
          items: ch.children.map((c) => formatFilterLeaf(c, mode, seq, isZh)),
        };
      }
      return { id: `gg-${seq.n}`, op: "not", ...(comment ? { comment } : {}), items: [{ ...formatFilterLeaf(ch, mode, seq, isZh), negated: true }] };
    }
    if (node.kind === "and" && node.children?.length) {
      return { id: `gg-${seq.n}`, op: "and", ...(comment ? { comment } : {}), items: node.children.map((ch) => formatFilterLeaf(ch, mode, seq, isZh)) };
    }
    return { id: `gg-${seq.n}`, op: "single", ...(comment ? { comment } : {}), items: [formatFilterLeaf(node, mode, seq, isZh)] };
  };

  if (root.kind === "and" && root.children?.length) {
    return root.children.map((ch) => toGroup(ch));
  }
  return [toGroup(root)];
}
