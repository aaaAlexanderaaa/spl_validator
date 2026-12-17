// Role: Pure, deterministic AST-to-Spatial-Topology builder (zero DOM, zero fabricated business prose).
import {
  collectExprFields,
  extractJoinKeys,
  formatExpr,
  parseLookupClause,
  parseRenamePairs,
  parseTstatsClause,
} from "@spl-validator/core";
import type { Command, Expression, FilterStageSummary, JsonAssignmentSnapshot, JsonSchemaNode, ValidationResult } from "@spl-validator/core";
import { stageAdvice } from "./stageEvidence.js";
import { buildEvalJsonMeta } from "./jsonSchemaPreview.js";
import { buildFieldLineageIndex } from "./topologyLineage.js";
import type { FieldLineageIndex } from "./topologyLineage.js";
import {
  COMPACT_CMDS,
  STATS_CMDS,
  TRIBUTARY_CMDS,
  buildGateGroups,
  classifyTheme,
  clipText,
  makeFieldChip,
} from "./topologyTypes.js";
import type {
  EvalBranchItem,
  FieldChipData,
  FieldMappingRow,
  GateClauseGroup,
  StageMacroBadge,
  TopologyBuildOptions,
  TopologyGraph,
  TopologyRow,
  TributaryInfo,
} from "./topologyTypes.js";

export * from "./topologyTypes.js";

type AssignmentIndex = Map<number, JsonAssignmentSnapshot[]>;
type EvalItem = { stageIndex: number; assignmentIndex: number; assign: Extract<Expression, { kind: "Assignment" }> };

function indexAssignments(result: ValidationResult): AssignmentIndex {
  const byStage: AssignmentIndex = new Map();
  for (const snapshot of result.outputSchema?.assignmentSnapshots ?? []) {
    if (snapshot.scopeId !== "root") continue;
    const values = byStage.get(snapshot.stageIndex) ?? [];
    values[snapshot.assignmentIndex] = snapshot;
    byStage.set(snapshot.stageIndex, values);
  }
  return byStage;
}

function assignmentPosition(snapshot?: JsonAssignmentSnapshot) {
  return {
    valueId: snapshot?.valueId, assignmentIndex: snapshot?.assignmentIndex,
    origStart: snapshot?.start?.offset, origEnd: snapshot?.end?.offset, origLine: snapshot?.start?.line,
  };
}

function findStageMacro(result: ValidationResult, cmd: Command): StageMacroBadge | undefined {
  for (const rec of result.macroExpansion?.expansions ?? []) {
    if (rec.status === "expanded") {
      if (cmd.start.offset >= rec.expandedStart && cmd.start.offset < rec.expandedEnd) {
        return { rawCall: rec.rawCall, macroName: rec.macroName, definition: rec.definition, status: rec.status };
      }
    } else if (rec.status === "undefined" || rec.status === "arity_mismatch" || rec.status === "cycle") {
      if (cmd.start.offset < rec.expandedEnd && cmd.end.offset > rec.expandedStart) {
        return { rawCall: rec.rawCall, macroName: rec.macroName, definition: rec.definition, status: rec.status };
      }
    }
  }
  return undefined;
}

function summarizeEvalExpr(
  expr: Expression,
  spl: string,
  isZh: boolean,
  schema?: JsonSchemaNode,
): { short: string; full: string; jsonPreview?: string; jsonPreviewCompact?: string; jsonSchema?: JsonSchemaNode } {
  const full = formatExpr(expr, spl);
  const jsonMeta = buildEvalJsonMeta(schema);
  if (expr.kind === "FunctionCall" && expr.name.toLowerCase() === "json_object") {
    const pairs = Math.floor(expr.args.length / 2);
    const short = pairs === 0 ? "json_object()" : isZh ? `json_object(${pairs} 组键值)` : `json_object(${pairs} pairs)`;
    return { short, full, ...jsonMeta };
  }
  if (
    expr.kind === "FunctionCall" &&
    expr.name.toLowerCase() === "if" &&
    expr.args.length === 3 &&
    expr.args[1]?.kind === "Literal" &&
    expr.args[2]?.kind === "Literal"
  ) {
    return { short: clipText(formatExpr(expr.args[0]!, spl), 44), full, ...jsonMeta };
  }
  return { short: clipText(full, 44), full, ...jsonMeta };
}

function buildEvalLayers(
  items: EvalItem[],
  result: ValidationResult,
  idx: FieldLineageIndex,
  spl: string,
  isZh: boolean,
  snapshots: AssignmentIndex,
): EvalBranchItem[][] {
  const writtenLayer = new Map<string, number>();
  const readLayer = new Map<string, number>();
  const layers: EvalBranchItem[][] = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i]!;
    const refs = new Set<string>();
    collectExprFields(it.assign.value, refs, spl);
    let layer = 0;
    for (const r of refs) {
      if (writtenLayer.has(r)) layer = Math.max(layer, writtenLayer.get(r)! + 1);
    }
    if (writtenLayer.has(it.assign.field_name)) layer = Math.max(layer, writtenLayer.get(it.assign.field_name)! + 1);
    if (readLayer.has(it.assign.field_name)) layer = Math.max(layer, readLayer.get(it.assign.field_name)! + 1);

    const snapshot = snapshots.get(it.stageIndex)?.[it.assignmentIndex];
    const schema = snapshot?.schema;
    const { short, full, jsonPreview, jsonPreviewCompact, jsonSchema } = summarizeEvalExpr(it.assign.value, spl, isZh, schema);
    const stage = result.lineage!.stages[it.stageIndex]!;
    while (layers.length <= layer) layers.push([]);
    layers[layer]!.push({
      id: `eb-${it.stageIndex}-${i}`,
      stageIndex: it.stageIndex,
      targetField: it.assign.field_name,
      inputs: [...refs].map((f) => makeFieldChip(f, "in", it.stageIndex, idx)),
      exprShort: short,
      exprFull: full,
      ...(jsonPreview ? { jsonPreview, jsonPreviewCompact, jsonSchema } : {}),
      assignmentIndex: it.assignmentIndex,
      valueId: snapshot?.valueId,
      origStart: snapshot?.start?.offset ?? stage.start.offset,
      origEnd: snapshot?.end?.offset ?? stage.end.offset,
      origLine: snapshot?.start?.line ?? stage.start.line,
      layer,
    });
    writtenLayer.set(it.assign.field_name, layer);
    for (const r of refs) readLayer.set(r, Math.max(readLayer.get(r) ?? 0, layer));
  }
  return layers;
}

export function buildTopologyGraph(result: ValidationResult, options?: TopologyBuildOptions): TopologyGraph {
  const isZh = (options?.locale ?? "zh-CN") === "zh-CN";
  const foldAdjacent = options?.foldAdjacent ?? true;
  const expanded = options?.expandedGroupIds ?? new Set<string>();
  const lineage = result.lineage;
  const stages = lineage?.stages ?? [];
  const cmds = result.ast?.commands ?? [];
  const workingSpl = result.macroExpansion?.didExpand
    ? result.macroExpansion.expandedSpl
    : (result.macroExpansion?.originalSpl ?? result._lexSpl ?? "");
  const lineageIndex = buildFieldLineageIndex(result);
  const snapshots = indexAssignments(result);
  const diagCounts = stageAdvice(result);

  const filterByStage = new Map<number, FilterStageSummary>();
  for (const fs of result.filterStages ?? []) filterByStage.set(fs.stageIndex, fs);

  const rows: TopologyRow[] = [];
  let i = 0;

  while (i < stages.length) {
    const st = stages[i]!;
    const cmd = cmds[i];

    // 1. Consecutive eval chain OR multi-assignment single eval -> deterministic read/write DAG
    if (st.canonicalCommand === "eval" && cmd) {
      let j = i;
      if (foldAdjacent) {
        while (j + 1 < stages.length && stages[j + 1]!.canonicalCommand === "eval") j += 1;
      }
      const groupId = `eval-g-${i}-${j}`;
      const evalItems: EvalItem[] = [];
      for (let k = i; k <= j; k++) {
        let assignmentIndex = 0;
        for (const arg of cmds[k]?.args ?? []) {
          const v = arg.value;
          if (v && typeof v === "object" && "kind" in v && (v as Expression).kind === "Assignment") {
            evalItems.push({ stageIndex: k, assignmentIndex: assignmentIndex++, assign: v as Extract<Expression, { kind: "Assignment" }> });
          }
        }
      }

      if (evalItems.length >= 2 && !expanded.has(groupId)) {
        const layers = buildEvalLayers(evalItems, result, lineageIndex, workingSpl, isZh, snapshots);
        const memberStages = Array.from({ length: j - i + 1 }, (_, off) => i + off);
        const span = { start: st.start.offset, end: stages[j]!.end.offset, line: st.start.line };
        let errs = 0; let warns = 0; let opts = 0;
        let evalMacro: StageMacroBadge | undefined;
        for (const m of memberStages) {
          const c = diagCounts.get(m);
          if (c) { errs += c.err; warns += c.warn; opts += c.opt; }
          if (!evalMacro && cmds[m]) evalMacro = findStageMacro(result, cmds[m]!);
        }
        const internalWrites = new Set(evalItems.map((e) => e.assign.field_name));
        const extInputStage = new Map<string, number>();
        for (const e of evalItems) {
          const s = new Set<string>();
          collectExprFields(e.assign.value, s, workingSpl);
          for (const f of s) {
            if (!internalWrites.has(f) && !extInputStage.has(f)) extInputStage.set(f, e.stageIndex);
          }
        }
        const extInputs = [...extInputStage.entries()];
        const isLargeFlatEval = layers.length === 1 && layers[0]!.length >= 7;

        if (isLargeFlatEval) {
          const flatMappings: FieldMappingRow[] = evalItems.map((it) => {
            const refs = new Set<string>();
            collectExprFields(it.assign.value, refs, workingSpl);
            const snapshot = snapshots.get(it.stageIndex)?.[it.assignmentIndex];
            const schema = snapshot?.schema;
            const { short, full, jsonPreview, jsonPreviewCompact, jsonSchema } = summarizeEvalExpr(it.assign.value, workingSpl, isZh, schema);
            return {
              inputs: [...refs].map((f) => makeFieldChip(f, "in", it.stageIndex, lineageIndex)),
              ...assignmentPosition(snapshot),
              output: makeFieldChip(it.assign.field_name, "out", it.stageIndex, lineageIndex, "+"),
              exprShort: short,
              exprFull: full,
              ...(jsonPreview ? { jsonPreview, jsonPreviewCompact, jsonSchema } : {}),
            };
          });
          rows.push({
            id: `row-${i}`,
            kind: "transform",
            theme: errs > 0 ? "error" : "eval",
            primaryStageIndex: i,
            memberStages,
            command: j > i ? `eval ×${j - i + 1}` : "eval",
            canonicalCommand: "eval",
            subtitle: isZh
              ? `批量构造 ${evalItems.length} 个字段${extInputs.length ? ` · 读取 ${extInputs.length} 个上游字段` : ""}`
              : `Builds ${evalItems.length} fields${extInputs.length ? ` · reads ${extInputs.length} upstream` : ""}`,
            origStart: span.start,
            origEnd: span.end,
            origLine: span.line,
            macro: evalMacro,
            errors: errs,
            warnings: warns,
            optimizations: opts,
            isFolded: j > i,
            foldGroupId: groupId,
            inputs: extInputs.map(([f, sIdx]) => makeFieldChip(f, "in", sIdx, lineageIndex)),
            outputs: [...internalWrites].map((f) => makeFieldChip(f, "out", j, lineageIndex, "+")),
            mappings: flatMappings,
          });
          i = j + 1;
          continue;
        }

        const firstParallel = layers[0]!.length;
        const mergeTargets = layers.length > 1 ? layers[layers.length - 1]!.map((b) => b.targetField).join(", ") : "";
        rows.push({
          id: `row-${i}`,
          kind: "eval_dag",
          theme: errs > 0 ? "error" : "eval",
          primaryStageIndex: i,
          memberStages,
          command: j > i ? `eval ×${j - i + 1}` : "eval",
          canonicalCommand: "eval",
          subtitle: isZh
            ? `${firstParallel > 1 ? `${firstParallel} 项并行计算` : `${evalItems.length} 项顺序计算`}${mergeTargets ? ` → ${mergeTargets}` : ""}`
            : `${evalItems.length} assignments${mergeTargets ? ` → ${mergeTargets}` : ""}`,
          origStart: span.start,
          origEnd: span.end,
          origLine: span.line,
          macro: evalMacro,
          errors: errs,
          warnings: warns,
          optimizations: opts,
          isFolded: j > i,
          foldGroupId: groupId,
          inputs: extInputs.map(([f, sIdx]) => makeFieldChip(f, "in", sIdx, lineageIndex)),
          outputs: [...internalWrites].map((f) => makeFieldChip(f, "out", j, lineageIndex, "+")),
          mappings: [],
          evalLayers: layers,
        });
        i = j + 1;
        continue;
      }
    }

    // 2. Single stage row
    const counts = diagCounts.get(i) ?? { err: 0, warn: 0, opt: 0 };
    const span = { start: st.start.offset, end: st.end.offset, line: st.start.line };
    const macro = cmd ? findStageMacro(result, cmd) : undefined;
    const theme = classifyTheme(st.canonicalCommand, i, st.category, counts.err > 0);
    const fs = filterByStage.get(i);

    let kind: TopologyRow["kind"] = "compact";
    let subtitle = "";
    let inputs: FieldChipData[] = st.reads.map((f) => makeFieldChip(f, "in", i, lineageIndex));
    let outputs: FieldChipData[] = st.writes.map((f) => makeFieldChip(f, "out", i, lineageIndex, "+"));
    const mappings: FieldMappingRow[] = [];
    let gateGroups: GateClauseGroup[] | undefined;
    let gateMode: TopologyRow["gateMode"];
    let granularityShift: string | undefined;
    let byKeys: FieldChipData[] | undefined;
    let droppedFields: string[] | undefined;
    let tributary: TributaryInfo | undefined;
    let compactDetail: string | undefined;

    if (i === 0 && st.category === "generating") {
      kind = "source";
      if (st.canonicalCommand === "tstats" || st.canonicalCommand === "mstats") {
        const parsed = cmd ? parseTstatsClause(workingSpl, cmd) : { outputs: [], byFields: [] };
        subtitle = isZh ? "索引元数据聚合" : "TSIDX aggregation";
        byKeys = parsed.byFields.map((f) => makeFieldChip(f, "key", i, lineageIndex));
        for (const o of parsed.outputs) {
          mappings.push({
            inputs: o.field ? [makeFieldChip(o.field, "in", i, lineageIndex)] : [],
            output: makeFieldChip(o.alias, "out", i, lineageIndex, "+"),
            exprShort: o.field ? `${o.fn}(${o.field})` : `${o.fn}()`,
          });
        }
      } else {
        subtitle = isZh ? "事件源" : "Event source";
        if (fs && fs.mode === "search" && fs.root.value !== "*") {
          gateGroups = buildGateGroups(fs.root, "search", options?.locale ?? "zh-CN");
          gateMode = "search";
        }
      }
    } else if (TRIBUTARY_CMDS.has(st.canonicalCommand) && cmd) {
      kind = "tributary";
      const keys = extractJoinKeys(cmd);
      const joinType = st.canonicalCommand === "join" ? String(cmd.options["type"] ?? (isZh ? "inner（默认）" : "inner (default)")) : undefined;
      subtitle = joinType ? `type=${joinType}` : isZh ? "子搜索汇入" : "Subsearch merge";
      const subCmds = cmd.subsearch?.pipeline?.commands ?? [];
      const s0 = cmd.subsearch?.start.offset ?? 0;
      const s1 = cmd.subsearch?.end.offset ?? 0;
      tributary = {
        kind: st.canonicalCommand === "join" ? "join" : "append",
        label: st.canonicalCommand === "join" ? `join · ${joinType}` : st.canonicalCommand,
        joinType,
        joinKeys: keys.map((f) => makeFieldChip(f, "key", i, lineageIndex)),
        innerCommands: subCmds.map((sc) => sc.name),
        snippet: s1 > s0 ? clipText(workingSpl.slice(s0, s1), 64) : "[ subsearch ]",
      };
    } else if ((st.canonicalCommand === "where" || st.canonicalCommand === "regex" || (st.canonicalCommand === "search" && i > 0)) && fs && fs.root.value !== "*") {
      kind = "filter_gate";
      gateMode = fs.mode === "regex" ? "regex" : fs.mode === "where" ? "where" : "search";
      gateGroups = buildGateGroups(fs.root, gateMode, options?.locale ?? "zh-CN");
      const hasAnd = gateGroups.length > 1;
      const hasOr = gateGroups.some((g) => g.op === "or");
      const firstGrp = gateGroups[0];
      subtitle =
        gateGroups.length === 1 && firstGrp?.op === "not_and"
          ? (isZh ? `排除 · 同时满足 ${firstGrp.items.length} 项则剔除` : `Exclude when all ${firstGrp.items.length} match`)
          : gateGroups.length === 1 && firstGrp?.op === "not_or"
            ? (isZh ? `排除 · 命中任一项则剔除 (${firstGrp.items.length})` : `Exclude if any of ${firstGrp.items.length} matches`)
            : hasAnd && hasOr
              ? (gateMode === "where" ? "where · NOT > AND > OR > XOR" : "search · NOT > OR > AND")
              : fs.root.kind === "xor" ? "XOR · " + (isZh ? "异或" : "exclusive OR")
              : fs.root.kind === "or"
                ? `OR · ${fs.conditionCount} ${isZh ? "条分支" : "branches"}`
                : `${fs.conditionCount} ${isZh ? "项条件" : "conditions"}`;
    } else if (STATS_CMDS.has(st.canonicalCommand) && cmd) {
      kind = "stats";
      granularityShift = st.dropsUnmentioned
        ? st.dataShape === "timeseries"
          ? (isZh ? "事件流 → 时序表" : "events → timeseries")
          : (isZh ? "事件流 → 汇总表" : "events → table")
        : (isZh ? "保留原事件流" : "preserves events");
      byKeys = [...(cmd.clauses.BY?.fields ?? []), ...(cmd.clauses.OVER?.fields ?? [])].map((f) => makeFieldChip(f, "key", i, lineageIndex));
      for (const agg of cmd.aggregations) {
        const outName = agg.alias ?? (agg.agg_field ? `${agg.function}(${agg.agg_field})` : agg.function);
        const inFields = new Set<string>();
        if (agg.agg_field && agg.agg_field !== "*") inFields.add(agg.agg_field);
        for (const a of agg.args) collectExprFields(a, inFields);
        mappings.push({
          inputs: [...inFields].map((f) => makeFieldChip(f, "in", i, lineageIndex)),
          output: makeFieldChip(outName, "out", i, lineageIndex, "+"),
          exprShort: agg.agg_field ? `${agg.function}(${agg.agg_field})` : `${agg.function}()`,
        });
      }
      if (st.dropped.length) droppedFields = [...st.dropped];
      subtitle = granularityShift;
    } else if (st.canonicalCommand === "table" || st.canonicalCommand === "fields") {
      kind = "projection";
      const isWildcard = cmd?.args.some((a) => a.value === "*");
      subtitle = isWildcard ? (isZh ? "全字段展开 (table *)" : "wildcard projection") : isZh ? `保留 ${st.activeFields.length} 列` : `keeps ${st.activeFields.length} cols`;
      outputs = st.activeFields.map((f) => makeFieldChip(f, "key", i, lineageIndex));
      inputs = [];
      if (st.dropped.length) droppedFields = [...st.dropped];
    } else if (st.canonicalCommand === "rename" && cmd) {
      kind = "transform";
      subtitle = isZh ? "字段重命名" : "Rename";
      for (const [oldN, newN] of parseRenamePairs(workingSpl, cmd)) {
        mappings.push({ inputs: [makeFieldChip(oldN, "in", i, lineageIndex)], output: makeFieldChip(newN, "out", i, lineageIndex) });
      }
    } else if (st.canonicalCommand === "eval" && cmd) {
      kind = "transform";
      subtitle = isZh ? "字段计算" : "Compute";
      let assignmentIndex = 0;
      for (const arg of cmd.args) {
        const v = arg.value;
        if (v && typeof v === "object" && "kind" in v && (v as Expression).kind === "Assignment") {
          const asg = v as Extract<Expression, { kind: "Assignment" }>;
          const refs = new Set<string>();
          collectExprFields(asg.value, refs, workingSpl);
          const snapshot = snapshots.get(i)?.[assignmentIndex++];
          const schema = snapshot?.schema;
          const { short, full, jsonPreview, jsonPreviewCompact, jsonSchema } = summarizeEvalExpr(asg.value, workingSpl, isZh, schema);
          mappings.push({
            inputs: [...refs].map((f) => makeFieldChip(f, "in", i, lineageIndex)),
            ...assignmentPosition(snapshot),
            output: makeFieldChip(asg.field_name, "out", i, lineageIndex, "+"),
            exprShort: short,
            exprFull: full,
            ...(jsonPreview ? { jsonPreview, jsonPreviewCompact, jsonSchema } : {}),
          });
        }
      }
    } else if ((st.canonicalCommand === "rex" || st.canonicalCommand === "spath") && cmd) {
      kind = "transform";
      subtitle = st.canonicalCommand === "rex" ? (isZh ? "正则捕获" : "Regex extract") : (isZh ? "结构化解析" : "Path extract");
      for (const w of st.writes) {
        mappings.push({ inputs: st.reads.map((f) => makeFieldChip(f, "in", i, lineageIndex)), output: makeFieldChip(w, "out", i, lineageIndex, "+") });
      }
    } else if (st.canonicalCommand === "lookup" && cmd) {
      kind = "transform";
      const parsed = parseLookupClause(workingSpl, cmd);
      subtitle = parsed.table ? `lookup · ${parsed.table}` : "lookup";
      for (const o of parsed.outputs) {
        mappings.push({
          inputs: parsed.keys.map((k) => makeFieldChip(k.eventField, "key", i, lineageIndex)),
          output: makeFieldChip(o.destField, "out", i, lineageIndex, "+"),
          exprShort: parsed.table ?? undefined,
        });
      }
    } else {
      kind = "compact";
      subtitle = COMPACT_CMDS.has(st.canonicalCommand) ? "" : st.category;
      compactDetail = clipText(st.snippet.replace(new RegExp(`^${st.command}\\s*`, "i"), ""), 56) || st.command;
    }

    rows.push({
      id: `row-${i}`,
      kind,
      theme,
      primaryStageIndex: i,
      memberStages: [i],
      command: st.command,
      canonicalCommand: st.canonicalCommand,
      subtitle,
      origStart: span.start,
      origEnd: span.end,
      origLine: span.line,
      macro,
      errors: counts.err,
      warnings: counts.warn,
      optimizations: counts.opt,
      isFolded: false,
      inputs,
      outputs,
      mappings,
      filterStage: fs,
      gateGroups,
      gateMode,
      granularityShift,
      byKeys,
      droppedFields,
      tributary,
      compactDetail,
    });
    i += 1;
  }

  return {
    rows,
    lineageIndex,
    stageCount: stages.length,
    finalFields: lineage?.finalFields ?? [],
    hasMacros: (result.macroExpansion?.expansions.length ?? 0) > 0,
  };
}
