// Role: Enforce pipeline-order constraints without maintaining a second dictionary of visible fields.
import type { Command, Pipeline, SubsearchRole } from "../ast.js";
import { addError, type ValidationResult } from "../models/result.js";
import { DEFAULT_REGISTRY, type Registry } from "../registry.js";
import { pos } from "../tokens.js";
import type { FieldLineageGraph } from "./lineageTypes.js";

export enum DataState {
  NONE = "no_data",
  EVENTS = "events",
  AGGREGATED = "aggregated",
  ANY = "any",
}

function isSummary(name: string): boolean {
  return ["stats", "chart", "timechart", "top", "rare", "tstats", "mstats", "geostats",
    "sistats", "sichart", "sitimechart", "sitop", "sirare", "contingency", "xyseries", "untable"].includes(name);
}

function sequenceError(result: ValidationResult, cmd: Command, reasonId: string, message: string): void {
  addError(result, "SPL010", message, cmd.start, cmd.end, undefined,
    { reasonId, params: { command: cmd.name } });
}

export function validateSequence(
  pipeline: Pipeline, result: ValidationResult, registry: Registry = DEFAULT_REGISTRY,
  role?: SubsearchRole, lineage?: FieldLineageGraph,
): void {
  if (!pipeline.commands.length) {
    addError(result, "SPL005", "Empty pipeline - add a search command", pos(1, 1, 0), pos(1, 1, 0));
    return;
  }

  let state = DataState.NONE;
  let lastSummary: Command | undefined;
  let tabular = false;
  let appended = false;
  for (const [i, cmd] of pipeline.commands.entries()) {
    const name = registry.canonicalCommandName(cmd.name);
    const def = registry.getCommand(name);
    // A child command's entry condition is owned by its parent branch role.
    // In particular appendpipe and foreach operate on inherited rows.
    if (!role && i === 0 && def && !registry.isGeneratingCommand(name)) {
      addError(result, "SPL001", "'" + cmd.name + "' requires input data. Start with a generating command or implicit search.",
        cmd.start, cmd.end, undefined, { reasonId: "command.first", params: { command: cmd.name } });
    }
    if (name === "map" && appended) {
      sequenceError(result, cmd, "sequence.map", "map cannot follow append or appendpipe");
    }
    if (name === "appendcols" && !tabular && role !== "inherit") {
      sequenceError(result, cmd, "sequence.appendcols", "appendcols requires transformed results on its left");
    }
    if (name === "append" || name === "appendpipe") appended = true;

    if (state === DataState.AGGREGATED && ["xmlkv", "multikv", "abstract"].includes(name)) {
      sequenceError(result, cmd, "sequence.aggregate", cmd.name + " requires event data after a transforming stage");
    }
    if (name === "timechart" && lastSummary) {
      const previous = lineage?.stages[i - 1];
      const prestats = /^(?:t|true|1)$/i.test(String(lastSummary.options.prestats ?? ""));
      const missing = previous
        ? previous.knownOut && !previous.activeFields.includes("_time")
        : lastSummary === pipeline.commands[i - 1] &&
          registry.canonicalCommandName(lastSummary.name) !== "timechart" &&
          !lastSummary.clauses.BY?.fields.includes("_time");
      if (missing && !prestats) {
        sequenceError(result, cmd, "sequence.aggregate", "timechart requires _time; the preceding transformation removed it");
      }
    }
    if (isSummary(name)) {
      lastSummary = cmd;
      state = DataState.AGGREGATED;
      tabular = true;
    } else if (name === "table" || (def?.type === "transforming" && !["sort", "transaction"].includes(name))) {
      tabular = true;
    } else if (state === DataState.NONE) {
      state = DataState.EVENTS;
    }
  }
}
