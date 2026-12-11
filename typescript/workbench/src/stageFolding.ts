// Role: Compute folded and compact-logical display stage columns for SPL lineage diagrams.
import type { FieldLineageGraph, FieldNode, StageLineage } from "@spl-validator/core";

export interface StageFoldingOptions {
  /** Collapse adjacent same-family stages (eval ×N, rename ×N, spath ×N). Default true. */
  foldAdjacent?: boolean;
  /** Group non-dependent eval stages across independent filter barriers while keeping filter cards visible. */
  compactLogicalView?: boolean;
  /** Folded group IDs that the user explicitly clicked to expand inline. */
  expandedGroupIds?: ReadonlySet<string>;
}

export interface DisplayStage {
  id: string;
  primaryStageIndex: number;
  memberStages: number[];
  command: string;
  category: StageLineage["category"];
  dataShape: StageLineage["dataShape"];
  snippet: string;
  dropsUnmentioned: boolean;
  droppedCount: number;
  activeCount: number;
  isFolded: boolean;
  isCompactCrossFilter: boolean;
  nodes: FieldNode[];
}

const FOLDABLE_COMMANDS = new Set(["eval", "rename", "spath", "rex", "convert"]);

function collectStageNodes(
  stageIndices: number[],
  lineage: FieldLineageGraph,
  showDropped: boolean,
): FieldNode[] {
  const byField = new Map<string, FieldNode>();
  const stageSet = new Set(stageIndices);
  const lastStageIdx = stageIndices[stageIndices.length - 1]!;

  for (const n of lineage.nodes) {
    if (!stageSet.has(n.stageIndex)) continue;
    // Prefer the most recent/meaningful action within the merged group
    const prev = byField.get(n.field);
    if (!prev || prev.action === "passthrough" || n.stageIndex >= prev.stageIndex) {
      byField.set(n.field, n);
    }
  }

  if (showDropped) {
    const lastStage = lineage.stages.find((s) => s.stageIndex === lastStageIdx);
    if (lastStage) {
      for (const df of lastStage.dropped.filter((f) => !f.startsWith("_")).slice(0, 4)) {
        if (!byField.has(df)) {
          byField.set(df, {
            id: `drop_s${lastStageIdx}:${df}`,
            stageIndex: lastStageIdx,
            field: df,
            action: "dropped",
          });
        }
      }
    }
  }

  // Show newly created/modified/extracted/aggregated/dropped fields first, passthroughs last
  const rank = (a: FieldNode["action"]) => (a === "passthrough" ? 2 : a === "source" ? 1 : 0);
  return [...byField.values()].sort((a, b) => rank(a.action) - rank(b.action));
}

function makeSingleDisplay(
  s: StageLineage,
  lineage: FieldLineageGraph,
  showDropped: boolean,
): DisplayStage {
  return {
    id: `stage-${s.stageIndex}`,
    primaryStageIndex: s.stageIndex,
    memberStages: [s.stageIndex],
    command: s.command,
    category: s.category,
    dataShape: s.dataShape,
    snippet: s.snippet,
    dropsUnmentioned: s.dropsUnmentioned,
    droppedCount: s.dropped.length,
    activeCount: s.activeFields.length,
    isFolded: false,
    isCompactCrossFilter: false,
    nodes: collectStageNodes([s.stageIndex], lineage, showDropped),
  };
}

function isIndependentEvalAcrossFilter(
  prevEvalStages: StageLineage[],
  filterStage: StageLineage,
  nextEvalStage: StageLineage,
): boolean {
  const prevWrites = new Set(prevEvalStages.flatMap((s) => s.writes));
  const filterReads = new Set(filterStage.reads);
  // Filter must NOT depend on any field produced by prevEvalStages
  for (const r of filterReads) {
    if (prevWrites.has(r)) return false;
  }
  // And nextEvalStage must NOT overwrite a field read by the filter (would change filter semantics if reordered)
  for (const w of nextEvalStage.writes) {
    if (filterReads.has(w)) return false;
  }
  // Avoid merging if dynamic `_time` is rewritten
  if (nextEvalStage.writes.includes("_time")) return false;
  return true;
}

/**
 * Group pipeline stages into display columns with optional adjacent folding and compact logical grouping.
 * Also builds a nodeId -> displayNodeId remapping so Bezier edges reconnect cleanly across folded columns.
 */
export function buildDisplayStages(
  lineage: FieldLineageGraph,
  options?: StageFoldingOptions & { showDropped?: boolean },
): { stages: DisplayStage[]; nodeRemap: Map<string, string> } {
  const foldAdjacent = options?.foldAdjacent ?? true;
  const compactLogical = options?.compactLogicalView ?? false;
  const expanded = options?.expandedGroupIds ?? new Set<string>();
  const showDropped = options?.showDropped ?? true;
  const rawStages = lineage.stages;

  if (!rawStages.length) return { stages: [], nodeRemap: new Map() };

  // Pass 1: Build raw stage groups (adjacent folding)
  interface RawGroup {
    id: string;
    members: StageLineage[];
    isCompactCrossFilter: boolean;
  }
  const groups: RawGroup[] = [];

  for (let i = 0; i < rawStages.length; i++) {
    const s = rawStages[i]!;
    const cname = s.command.toLowerCase();
    const prev = groups[groups.length - 1];
    const prevName = prev?.members[0]?.command.toLowerCase();

    if (
      foldAdjacent &&
      prev &&
      FOLDABLE_COMMANDS.has(cname) &&
      prevName === cname &&
      !s.dropsUnmentioned
    ) {
      prev.members.push(s);
    } else {
      groups.push({ id: `grp-${s.stageIndex}`, members: [s], isCompactCrossFilter: false });
    }
  }

  // Pass 2: In compactLogicalView, pull independent `eval` group right after a `where`/`search` barrier
  // into the preceding `eval` group when neither depends on the barrier's fields (keeping the filter card visible!).
  if (compactLogical) {
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i + 2 < groups.length; i++) {
        const gPrev = groups[i]!;
        const gMid = groups[i + 1]!;
        const gNext = groups[i + 2]!;
        const isPrevEval = gPrev.members[0]!.command.toLowerCase() === "eval";
        const midCmd = gMid.members[0]!.command.toLowerCase();
        const isMidFilter = gMid.members.length === 1 && (midCmd === "where" || midCmd === "search");
        const isNextEval = gNext.members[0]!.command.toLowerCase() === "eval";

        if (
          isPrevEval &&
          isMidFilter &&
          isNextEval &&
          gNext.members.every((ns) => isIndependentEvalAcrossFilter(gPrev.members, gMid.members[0]!, ns))
        ) {
          gPrev.members.push(...gNext.members);
          gPrev.isCompactCrossFilter = true;
          groups.splice(i + 2, 1);
          changed = true;
          break;
        }
      }
    }
  }

  // Pass 3: Expand any group explicitly toggled open by the user, and construct DisplayStage[]
  const displayStages: DisplayStage[] = [];
  const nodeRemap = new Map<string, string>();

  for (const grp of groups) {
    if (grp.members.length === 1 || expanded.has(grp.id)) {
      for (const s of grp.members) {
        const ds = makeSingleDisplay(s, lineage, showDropped);
        // Tag individually expanded items with parent group id so user can re-collapse
        if (grp.members.length > 1) ds.id = grp.id;
        displayStages.push(ds);
        for (const n of ds.nodes) nodeRemap.set(n.id, n.id);
      }
      continue;
    }

    const first = grp.members[0]!;
    const last = grp.members[grp.members.length - 1]!;
    const memberIndices = grp.members.map((m) => m.stageIndex);
    const nodes = collectStageNodes(memberIndices, lineage, showDropped);
    const fieldToAnchor = new Map<string, string>();
    for (const n of nodes) fieldToAnchor.set(n.field, n.id);

    // Map all internal member nodes to the consolidated display node ID for clean edge wiring
    for (const n of lineage.nodes) {
      if (memberIndices.includes(n.stageIndex)) {
        const mapped = fieldToAnchor.get(n.field);
        if (mapped) nodeRemap.set(n.id, mapped);
      }
    }

    const writtenFields = [...new Set(grp.members.flatMap((m) => m.writes))];
    const snippet = writtenFields.length
      ? `${writtenFields.slice(0, 4).join(", ")}${writtenFields.length > 4 ? ` +${writtenFields.length - 4}` : ""}`
      : first.snippet;

    displayStages.push({
      id: grp.id,
      primaryStageIndex: first.stageIndex,
      memberStages: memberIndices,
      command: `${first.command} ×${grp.members.length}`,
      category: first.category,
      dataShape: last.dataShape,
      snippet,
      dropsUnmentioned: false,
      droppedCount: 0,
      activeCount: last.activeFields.length,
      isFolded: true,
      isCompactCrossFilter: grp.isCompactCrossFilter,
      nodes,
    });
  }

  return { stages: displayStages, nodeRemap };
}
