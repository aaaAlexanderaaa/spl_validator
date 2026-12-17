// Role: Validate one level of branch contracts; the orchestrator visits each nested scope exactly once.
import type { Command, Pipeline, Subsearch } from "../ast.js";
import { addError, addWarning, type ValidationResult } from "../models/result.js";
import { branchRole } from "../parseSimple/helpers.js";
import { DEFAULT_REGISTRY, type Registry } from "../registry.js";

function streamable(command: Command, registry: Registry): boolean {
  const name = registry.canonicalCommandName(command.name);
  if (name === "search" || name === "macro") return true;
  if (["table", "eventstats", "map"].includes(name)) return false;
  const def = registry.getCommand(name);
  // Unknown commands are diagnosed by command validation; do not infer their behavior.
  return !def || def.type === "streaming" || def.type === "streaming_centralized";
}

export function validateSubsearch(
  parentCmd: Command, subsearch: Subsearch, result: ValidationResult, registry: Registry = DEFAULT_REGISTRY,
): void {
  const commands = subsearch.pipeline?.commands;
  if (!commands?.length) {
    addError(result, "SPL022", "Empty subsearch - subsearch must contain at least one command",
      subsearch.start, subsearch.end, undefined, { reasonId: "subsearch.empty" });
    return;
  }
  const parent = registry.canonicalCommandName(parentCmd.name);
  const role = subsearch.role ?? branchRole(parent);
  const first = commands[0]!;
  const last = commands.at(-1)!;
  const mode = String(parentCmd.options.mode ?? "multifield").toLowerCase();

  if (role === "inherit") return;
  if (role !== "template" && !registry.isGeneratingCommand(first.name)) {
    addError(result, "SPL021", "Subsearch must start with a generating command, got '" + first.name + "'",
      first.start, first.end, "Add 'search' at the beginning of the subsearch",
      { reasonId: "subsearch.first", params: { command: first.name, parent, role } });
    return;
  }
  if (role === "streamBranch" || role === "template") {
    for (const inner of commands) {
      const name = registry.canonicalCommandName(inner.name);
      if (role === "template" && mode !== "multifield") {
        if (name !== "eval" && name !== "macro") {
          addError(result, "SPL021", "foreach mode=" + mode + " permits only eval in its template",
            inner.start, inner.end, undefined,
            { reasonId: "foreach.mode", params: { command: inner.name, key: mode, parent } });
        }
      } else if (!streamable(inner, registry)) {
        addError(result, "SPL021", parent + " requires streaming commands, got '" + inner.name + "'",
          inner.start, inner.end, undefined,
          { reasonId: "subsearch.streaming", params: { command: inner.name, parent, role } });
      }
    }
    return;
  }

  if (role === "relation") {
    const projected = commands.some(c => ["fields", "table", "stats", "chart", "timechart", "top", "rare",
      "tstats", "mstats", "return", "format"].includes(registry.canonicalCommandName(c.name)));
    if (!projected) {
      addWarning(result, "BEST010", "The right side of join has no explicit field projection",
        parentCmd.start, parentCmd.end, "Use fields or table to retain join keys and the required right-hand columns.",
        { reasonId: "join.projection", params: { command: parent } });
    }
    return;
  }
  if (role === "predicate" || role === "scalar") {
    if (!["return", "table", "fields", "format", "head"].includes(registry.canonicalCommandName(last.name))) {
      addWarning(result, "BEST010", "Subsearch should typically end with return, table, or fields to limit output",
        last.start, last.end, "Project only the values needed by the surrounding expression.",
        { reasonId: "subsearch.projection", params: { command: parent, role } });
    }
  }
}

export function validateAllSubsearches(
  pipeline: Pipeline, result: ValidationResult, registry: Registry = DEFAULT_REGISTRY,
): void {
  for (const cmd of pipeline.commands) {
    const branches = cmd.subsearches ?? (cmd.subsearch ? [cmd.subsearch] : []);
    for (const child of branches) validateSubsearch(cmd, child, result, registry);
  }
}
