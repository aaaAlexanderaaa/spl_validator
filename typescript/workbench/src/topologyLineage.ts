// Role: Deterministic bidirectional field-lineage index for any source, intermediate, dropped, or output SPL field.
import type { FieldLineageGraph, LineageEdge, StageLineage, ValidationResult } from "@spl-validator/core";

export type FieldEventKind = "source" | "derive" | "filter" | "keep" | "drop" | "broken";

export interface FieldTraceEvent {
  stageIndex: number;
  command: string;
  field: string;
  kind: FieldEventKind;
  role: "upstream" | "focus" | "downstream" | "broken";
  dashed: boolean;
  labelZh: string;
  labelEn: string;
  detail?: string;
}

export interface FieldTraceResult {
  field: string;
  upstreamFields: string[];
  downstreamFields: string[];
  events: FieldTraceEvent[];
  stageRoles: Map<number, "focus" | "active" | "broken">;
  brokenAtStage: number | null;
  droppedAtStage: number | null;
}

export interface FieldLineageIndex {
  /** All distinct user-visible fields participating in the pipeline (ordered by final outputs first, then intermediates). */
  allFields: string[];
  /** Unregistered fields flagged by FLD001 keyed by stageIndex -> Set<field>. */
  unregisteredByStage: Map<number, Set<string>>;
  /** Dropped-then-referenced fields flagged by LIN001 keyed by stageIndex -> Map<field, droppedByStage>. */
  brokenByStage: Map<number, Map<string, { droppedByStage?: number; droppedByCommand?: string }>>;
  /** First stage that created or introduced each field. */
  originStage: Map<string, number>;
  /** Compute full bidirectional trace for any field in O(|stages| + |edges|). */
  traceField: (fieldName: string) => FieldTraceResult;
}

const FILTER_READ_CMDS = new Set(["where", "search", "regex", "sort", "dedup", "join"]);

function extractFld001Fields(msg: string): string[] {
  const single = /Field '([^']+)'/.exec(msg);
  if (single?.[1]) return [single[1]];
  const multi = /:\s*([A-Za-z0-9_.,\s-]+)$/.exec(msg);
  if (multi?.[1]) {
    return multi[1].split(",").map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function actionLabels(action: string, cmd: string): { zh: string; en: string } {
  switch (action) {
    case "source": return { zh: "数据源", en: "source" };
    case "renamed": return { zh: "改名", en: "rename" };
    case "extracted": return { zh: "提取", en: cmd };
    case "enriched": return { zh: "关联补充", en: "lookup" };
    case "aggregated": return { zh: "聚合产出", en: "agg" };
    case "grouped": return { zh: "BY 分组", en: "group" };
    case "modified": return { zh: "改写", en: "modify" };
    case "created": return { zh: "计算生成", en: "eval" };
    case "passthrough": return { zh: "保留输出", en: "keep" };
    default: return { zh: cmd, en: cmd };
  }
}

export function buildFieldLineageIndex(result: ValidationResult): FieldLineageIndex {
  const lineage = result.lineage;
  const stages = lineage?.stages ?? [];
  const edges = lineage?.edges ?? [];

  const unregisteredByStage = new Map<number, Set<string>>();
  const stageLineRanges = stages.map((s) => ({
    idx: s.stageIndex,
    startLine: s.start.line,
    endLine: s.end.line,
  }));

  const findStageForLine = (line: number): number => {
    const hit = stageLineRanges.find((r) => line >= r.startLine && line <= r.endLine);
    return hit ? hit.idx : -1;
  };

  for (const issue of [...result.errors, ...result.warnings]) {
    if (issue.code !== "FLD001") continue;
    const line = issue.expandedStart?.line ?? issue.start.line;
    const sIdx = findStageForLine(line);
    if (sIdx < 0) continue;
    const set = unregisteredByStage.get(sIdx) ?? new Set<string>();
    for (const f of extractFld001Fields(issue.message)) set.add(f);
    unregisteredByStage.set(sIdx, set);
  }

  const brokenByStage = new Map<number, Map<string, { droppedByStage?: number; droppedByCommand?: string }>>();
  for (const diag of lineage?.diagnostics ?? []) {
    if (diag.code !== "LIN001") continue;
    const map = brokenByStage.get(diag.stageIndex) ?? new Map();
    map.set(diag.field, { droppedByStage: diag.droppedByStage, droppedByCommand: diag.droppedByCommand });
    brokenByStage.set(diag.stageIndex, map);
  }

  // Track first write/source stage for each field
  const originStage = new Map<string, number>();
  for (const s of stages) {
    for (const w of s.writes) {
      if (!originStage.has(w)) originStage.set(w, s.stageIndex);
    }
  }
  for (const n of lineage?.nodes ?? []) {
    if (!originStage.has(n.field)) originStage.set(n.field, n.stageIndex);
  }

  // Adjacency maps on field names via real lineage edges
  const parentsOf = new Map<string, Set<string>>();
  const childrenOf = new Map<string, Set<string>>();
  const addAdj = (map: Map<string, Set<string>>, k: string, v: string) => {
    if (!k || !v || k === v) return;
    const set = map.get(k) ?? new Set<string>();
    set.add(v);
    map.set(k, set);
  };
  for (const e of edges) {
    addAdj(parentsOf, e.toField, e.fromField);
    addAdj(childrenOf, e.fromField, e.toField);
  }

  // Ordered unique field catalog: final outputs first, then written intermediates, then read fields
  const allSet = new Set<string>();
  for (const f of lineage?.finalFields ?? []) allSet.add(f);
  for (const s of stages) {
    for (const w of s.writes) allSet.add(w);
    for (const r of s.reads) allSet.add(r);
  }
  const allFields = [...allSet];

  const collectReachable = (start: string, adj: Map<string, Set<string>>): string[] => {
    const visited = new Set<string>();
    const queue = [...(adj.get(start) ?? [])];
    while (queue.length) {
      const cur = queue.shift()!;
      if (cur === start || visited.has(cur)) continue;
      visited.add(cur);
      for (const nxt of adj.get(cur) ?? []) {
        if (!visited.has(nxt) && nxt !== start) queue.push(nxt);
      }
    }
    return [...visited];
  };

  const traceField = (fieldName: string): FieldTraceResult => {
    const upstreamFields = collectReachable(fieldName, parentsOf);
    const downstreamFields = collectReachable(fieldName, childrenOf);
    const upSet = new Set(upstreamFields);
    const downSet = new Set(downstreamFields);

    const events: FieldTraceEvent[] = [];
    const stageRoles = new Map<number, "focus" | "active" | "broken">();
    let brokenAtStage: number | null = null;
    let droppedAtStage: number | null = null;

    const nodesByStageField = new Map<string, { action: string; detail?: string }>();
    for (const n of lineage?.nodes ?? []) {
      nodesByStageField.set(`${n.stageIndex}::${n.field}`, { action: n.action, detail: n.expression ?? n.sourceDetail });
    }

    const markRole = (stageIdx: number, role: "focus" | "active" | "broken") => {
      const prev = stageRoles.get(stageIdx);
      if (prev === "broken") return;
      if (role === "broken" || role === "focus" || !prev) {
        stageRoles.set(stageIdx, role);
      }
    };

    for (const s of stages) {
      const brokenMap = brokenByStage.get(s.stageIndex);
      const isBrokenTarget = brokenMap?.has(fieldName) ?? false;
      const isDroppedHere = s.dropped.includes(fieldName);
      const writesFocus = s.writes.includes(fieldName);
      const readsFocus = s.reads.includes(fieldName);
      const writesUp = upstreamFields.find((u) => s.writes.includes(u) || (s.stageIndex === 0 && nodesByStageField.has(`0::${u}`)));
      const writesDown = downstreamFields.find((d) => s.writes.includes(d));
      const readsDown = downstreamFields.find((d) => s.reads.includes(d));

      if (isBrokenTarget) {
        brokenAtStage = s.stageIndex;
        markRole(s.stageIndex, "broken");
        events.push({
          stageIndex: s.stageIndex,
          command: s.command,
          field: fieldName,
          kind: "broken",
          role: "broken",
          dashed: true,
          labelZh: "引用断链",
          labelEn: "broken ref",
        });
        continue;
      }

      if (isDroppedHere) {
        if (droppedAtStage === null) droppedAtStage = s.stageIndex;
        markRole(s.stageIndex, brokenByStage.size ? "broken" : "active");
        events.push({
          stageIndex: s.stageIndex,
          command: s.command,
          field: fieldName,
          kind: "drop",
          role: "broken",
          dashed: true,
          labelZh: `${s.command} 丢弃`,
          labelEn: `dropped`,
        });
        continue;
      }

      if (writesFocus || (s.stageIndex === 0 && nodesByStageField.has(`0::${fieldName}`) && (readsFocus || edges.some((e) => e.fromField === fieldName && e.fromStage === 0)))) {
        const info = nodesByStageField.get(`${s.stageIndex}::${fieldName}`);
        const lbl = actionLabels(info?.action ?? "created", s.command);
        markRole(s.stageIndex, "focus");
        events.push({
          stageIndex: s.stageIndex,
          command: s.command,
          field: fieldName,
          kind: s.stageIndex === 0 ? "source" : "derive",
          role: "focus",
          dashed: false,
          labelZh: lbl.zh,
          labelEn: lbl.en,
          detail: info?.detail,
        });
        continue;
      }

      if (readsFocus) {
        const isKeepCmd = s.canonicalCommand === "table" || s.canonicalCommand === "fields";
        const isFilter = FILTER_READ_CMDS.has(s.canonicalCommand);
        const derivedTarget =
          edges.find((e) => e.toStage === s.stageIndex && e.fromField === fieldName)?.toField ??
          writesDown ??
          s.writes[0] ??
          "";
        markRole(s.stageIndex, "focus");
        events.push({
          stageIndex: s.stageIndex,
          command: s.command,
          field: fieldName,
          kind: isKeepCmd ? "keep" : isFilter ? "filter" : "derive",
          role: "downstream",
          dashed: isFilter,
          labelZh: isKeepCmd ? "保留输出" : s.canonicalCommand === "sort" ? "排序" : isFilter ? "条件过滤" : `派生 ${derivedTarget}`.trim(),
          labelEn: isKeepCmd ? "kept" : isFilter ? "filter" : derivedTarget ? `-> ${derivedTarget}` : "used",
        });
        continue;
      }

      if (writesUp) {
        const info = nodesByStageField.get(`${s.stageIndex}::${writesUp}`);
        const lbl = actionLabels(info?.action ?? "source", s.command);
        markRole(s.stageIndex, "active");
        events.push({
          stageIndex: s.stageIndex,
          command: s.command,
          field: writesUp,
          kind: s.stageIndex === 0 ? "source" : "derive",
          role: "upstream",
          dashed: false,
          labelZh: `上游 · ${lbl.zh}`,
          labelEn: `up · ${lbl.en}`,
        });
        continue;
      }

      if (writesDown || readsDown) {
        const target = writesDown ?? readsDown!;
        const isKeep = s.canonicalCommand === "table" || s.canonicalCommand === "fields";
        const isFilter = !writesDown && FILTER_READ_CMDS.has(s.canonicalCommand);
        markRole(s.stageIndex, "active");
        events.push({
          stageIndex: s.stageIndex,
          command: s.command,
          field: target,
          kind: isKeep ? "keep" : isFilter ? "filter" : "derive",
          role: "downstream",
          dashed: isFilter,
          labelZh: isKeep ? "下游输出" : isFilter ? "下游过滤" : "下游派生",
          labelEn: isKeep ? "output" : isFilter ? "filter" : "derived",
        });
      }
    }

    // Keep ordering deterministic by stageIndex; ensure upstream/downstream sets exclude focus
    upSet.delete(fieldName);
    downSet.delete(fieldName);

    return {
      field: fieldName,
      upstreamFields: [...upSet],
      downstreamFields: [...downSet],
      events,
      stageRoles,
      brokenAtStage,
      droppedAtStage,
    };
  };

  return {
    allFields,
    unregisteredByStage,
    brokenByStage,
    originStage,
    traceField,
  };
}
