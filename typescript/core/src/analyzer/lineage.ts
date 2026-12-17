// Role: Project the shared field transfer into scoped lineage nodes, edges, diagnostics and traces.
import type { Pipeline } from "../ast.js";
import { attachFieldTransfer, bindBranchTransfer, fieldTransferFor } from "./fieldTransfer.js";
import type { FieldTransfer, FieldWrite, TransferOptions, TransferStage } from "./fieldTransfer.js";
import { commandSlice, TRANSFORMING_DROP_CMDS } from "./lineageExtractors.js";
import { buildOriginTraces, type ValueSource } from "./lineageOrigins.js";
import type {
  FieldLineageGraph, FieldNode, FieldPresence, LineageDiagnostic, LineageEdge, StageLineage,
} from "./lineageTypes.js";
export type * from "./lineageTypes.js";

function edgeKind(write: FieldWrite): LineageEdge["kind"] {
  if (write.branch) return "passthrough";
  switch (write.action) {
    case "grouped": return "group_by";
    case "aggregated": return "aggregate";
    case "extracted": return "extract";
    case "enriched": return "lookup";
    case "renamed": return "rename";
    case "passthrough": return "passthrough";
    default: return "eval";
  }
}

function stageView(stage: TransferStage, spl: string): StageLineage {
  const { command, category, canonical, reads, writes, after, dropped, scopeId } = stage;
  const presence = new Map<string, FieldPresence>(dropped.map((name) => [name, "absent"]));
  for (const miss of stage.missing) presence.set(miss.value.field, miss.state);
  for (const [name, value] of after) presence.set(name, value.presence);
  return {
    stageIndex: stage.index, scopeId, command: command.name, canonicalCommand: canonical, category,
    snippet: commandSlice(spl, command), start: command.start, end: command.end, dataShape: stage.shape,
    reads: [...reads], writes: [...new Set(writes.map((w) => w.field))], dropped: [...dropped],
    activeFields: [...after.keys()], dropsUnmentioned: stage.dropsUnmentioned,
    knownIn: stage.knownIn, knownOut: stage.knownOut,
    presence: Object.fromEntries(presence),
    activeValueIds: Object.fromEntries([...after].map(([name, v]) => [name, v.valueId])),
    readValueIds: stage.readValues.map((v) => v.valueId), writeValueIds: writes.map((v) => v.valueId),
    branchScopes: stage.branches.map((br) => br.scopeId), branchReads: stage.branchReads,
    cardinality: stage.cardinality, order: stage.order, sortKeyIn: stage.sortKeyIn, sortKeyOut: stage.sortKeyOut,
    opaque: stage.opaque, partialReasons: stage.partialReasons,
  };
}

function recordMissing(
  stage: TransferStage, displayStage: number, nodes: Map<string, FieldNode>, absent: Set<string>,
  diagnostics: LineageDiagnostic[],
): void {
  const { command, scopeId, index } = stage;
  for (const { value, state, droppedBy } of stage.missing) {
    const { field, valueId } = value;
    if (state === "absent") absent.add(valueId);
    nodes.set(valueId, {
      id: valueId, valueId, field, action: "missing", scopeId, presence: state,
      stageIndex: displayStage, localStageIndex: index,
    });
    if (!droppedBy) continue;
    const previous = droppedBy.command;
    diagnostics.push({
      code: "LIN001", field, scopeId, stageIndex: index, command: command.name, start: command.start, end: command.end,
      droppedByScope: droppedBy.scopeId, droppedByStage: droppedBy.index, droppedByCommand: previous,
      message: "Field '" + field + "' referenced in '" + command.name + "' was dropped earlier by '" +
        previous + "' (stage " + (droppedBy.index + 1) + ")",
      suggestion: TRANSFORMING_DROP_CMDS.has(previous.toLowerCase())
        ? "Include '" + field + "' in BY or values(" + field + "), or use eventstats to preserve original fields."
        : "Keep '" + field + "' before '" + command.name + "' or adjust '" + previous + "'.",
    });
  }
}

export function analyzeLineage(
  pipeline: Pipeline, sourceOrOptions: string | TransferOptions = "", options: TransferOptions = {},
): FieldLineageGraph {
  const spl = typeof sourceOrOptions === "string" ? sourceOrOptions : "";
  const opts = typeof sourceOrOptions === "string" ? options : sourceOrOptions;
  const transfer = fieldTransferFor(pipeline, spl, opts);
  const nodes = new Map<string, FieldNode>();
  const sources = new Map<string, ValueSource>();
  const absent = new Set<string>();
  const edges: LineageEdge[] = [];
  const diagnostics: LineageDiagnostic[] = [];
  const branchStages = new Map<string, StageLineage[]>();

  // The top-level display index remains compatible with existing consumers.
  // Nested values additionally retain their own scope and local stage ordinal.
  const stages: StageLineage[] = [];
  const pending: Array<{ flow: FieldTransfer; parentIndex?: number }> = [{ flow: transfer }];
  while (pending.length) {
    const { flow, parentIndex } = pending.pop()!;
    const views: StageLineage[] = parentIndex === undefined ? stages : [];
    if (parentIndex !== undefined) branchStages.set(flow.scopeId, views);
    for (const stage of flow.stages) {
      const displayStage = parentIndex ?? stage.index;
      for (const child of stage.branches) pending.push({ flow: child, parentIndex: displayStage });
      recordMissing(stage, displayStage, nodes, absent, diagnostics);
      for (const [writeIndex, write] of stage.writes.entries()) {
        const { valueId, field, action, detail, external, assignmentIndex, presence, multivalue, partialReasons } = write;
        sources.set(valueId, { write, stage });
        nodes.set(valueId, {
          id: valueId, valueId, field, action, assignmentIndex, writeIndex, presence, multivalue, partialReasons,
          scopeId: flow.scopeId, stageIndex: displayStage, localStageIndex: stage.index,
          expression: action === "source" ? undefined : detail,
          sourceDetail: external ?? (action === "source" ? detail : undefined),
        });
      }
      views.push(stageView(stage, spl));
    }
  }
  for (const { write } of sources.values()) {
    const target = nodes.get(write.valueId)!;
    for (const input of write.inputs) {
      const from = nodes.get(input.valueId);
      if (!from) continue;
      edges.push({
        id: "e" + (edges.length + 1), fromNodeId: from.id, toNodeId: target.id,
        fromStage: from.stageIndex, toStage: target.stageIndex, fromField: from.field, toField: write.field,
        kind: edgeKind(write), label: write.detail ?? write.external,
      });
    }
  }
  const graph: FieldLineageGraph = {
    stages, nodes: [...nodes.values()], edges, diagnostics,
    finalFields: [...transfer.final.keys()],
    outputOrigins: buildOriginTraces(transfer.final, Math.max(0, stages.length - 1), sources, absent),
    partialReasons: transfer.partialReasons,
    ...(branchStages.size ? { branchStages: Object.fromEntries(branchStages) } : {}),
  };
  attachFieldTransfer(graph, pipeline, transfer, opts);
  return graph;
}

/** Branch optimizer view: retain the parent graph's IDs and transfer, not another analysis. */
export function lineageForScope(lineage: FieldLineageGraph, scopeId: string): FieldLineageGraph | undefined {
  if (scopeId === "root") return lineage;
  const stages = lineage.branchStages?.[scopeId];
  if (!stages) return undefined;
  const graph = {
    ...lineage, stages, finalFields: stages.at(-1)?.activeFields ?? [],
    diagnostics: lineage.diagnostics.filter((d) => d.scopeId === scopeId),
  };
  bindBranchTransfer(lineage, graph, scopeId);
  return graph;
}
