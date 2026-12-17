// Role: Single per-request field transfer pass consumed by lineage, checks, schema and optimizer.
import type { Pipeline } from "../ast.js";
import { DEFAULT_REGISTRY, type Registry } from "../registry.js";
import type { FieldLineageGraph } from "./lineageTypes.js";
import { TRANSFORMING_DROP_CMDS } from "./lineageExtractors.js";
import { initialEnv, TransferBuilder } from "./fieldTransferState.js";
import { transferBranches, type BranchRequest } from "./fieldTransferBranches.js";
import { aggregate, evalAssignments, projectFields, renameFields } from "./fieldTransferTransforms.js";
import { lookupFields, makeResults, searchFields, streamingCommand } from "./fieldTransferCommands.js";
import type { FieldTransfer, TransferOptions } from "./fieldTransferTypes.js";

export type * from "./fieldTransferTypes.js";

const transferKey = Symbol("field transfer");
interface TransferEntry {
  pipeline: Pipeline;
  registry: Registry;
  context: TransferOptions["context"];
  transfer: FieldTransfer;
  scopes: Map<string, FieldTransfer>;
}
type WithTransfer = FieldLineageGraph & { [transferKey]?: TransferEntry };

// Keep derivation data local to the result, out of JSON payloads and away
// from shared mutable caches. Deserialized graphs can always be recomputed.
export function attachFieldTransfer(
  graph: FieldLineageGraph, pipeline: Pipeline, transfer: FieldTransfer, options: TransferOptions,
): void {
  const scopes = new Map<string, FieldTransfer>();
  const stack = [transfer];
  while (stack.length) {
    const item = stack.pop()!;
    scopes.set(item.scopeId, item);
    for (const stage of item.stages) for (const child of stage.branches) stack.push(child);
  }
  const entry: TransferEntry = {
    pipeline, registry: options.registry ?? DEFAULT_REGISTRY, context: options.context, transfer, scopes,
  };
  Object.defineProperty(graph, transferKey, { value: entry });
}

export function bindBranchTransfer(root: FieldLineageGraph, graph: FieldLineageGraph, scope: string): void {
  const entry = (root as WithTransfer)[transferKey];
  const transfer = entry?.scopes.get(scope);
  if (entry && transfer) Object.defineProperty(graph, transferKey, { value: { ...entry, transfer } });
}

function applyCommand(b: TransferBuilder, spl: string, registry: Registry, options: TransferOptions): void {
  switch (b.canonical) {
    case "search": case "metasearch":
      searchFields(b, options.context);
      return;
    case "makeresults":
      makeResults(b);
      return;
    case "inputlookup": case "inputcsv": case "lookup":
      lookupFields(b, spl, options.context);
      return;
    case "eval":
      evalAssignments(b, spl);
      return;
    case "fields": case "table":
      projectFields(b, spl);
      return;
    case "rename":
      renameFields(b, spl);
      return;
    case "tstats": case "mstats":
      searchFields(b, options.context);
      aggregate(b, spl);
      return;
    case "macro":
      if (options.conservativeUnknown !== false) b.opaque("unexpanded_macro");
      return;
    case "noop": case "localop": case "outputlookup": case "outputcsv": case "collect": case "sendemail":
      return;
  }
  if (TRANSFORMING_DROP_CMDS.has(b.canonical) || ["eventstats", "streamstats"].includes(b.canonical)) {
    aggregate(b, spl);
  } else if (!streamingCommand(b, spl) && options.conservativeUnknown !== false) {
    b.opaque(registry.getCommand(b.canonical) ? "unspecified_effect" : "unknown_command");
  }
}

export function fieldTransferFor(pipeline: Pipeline, spl = "", options: TransferOptions = {}): FieldTransfer {
  const entry = (options.lineage as WithTransfer | undefined)?.[transferKey];
  if (entry && (entry.pipeline === pipeline || (entry.transfer.scopeId !== "root" &&
      entry.transfer.stages[0]?.command.start.offset === pipeline.commands[0]?.start.offset))
      && (!options.registry || entry.registry === options.registry)
      && (!options.context || entry.context === options.context) && options.conservativeUnknown !== false) {
    return entry.transfer;
  }

  const registry = options.registry ?? DEFAULT_REGISTRY;
  const templateBudget = { remaining: 256 };
  function* analyze({ pipeline: branch, scopeId, env }: BranchRequest): Generator<BranchRequest, FieldTransfer, FieldTransfer> {
    const result: FieldTransfer = { scopeId, stages: [], final: env.fields, known: env.closed };
    const reasons = new Set<string>();
    for (const [index, cmd] of branch.commands.entries()) {
      const canonical = registry.canonicalCommandName(cmd.name);
      const builder = new TransferBuilder(env, scopeId, index, cmd, canonical, registry);
      const merged = yield* transferBranches(builder, templateBudget, options.context);
      if (!merged) applyCommand(builder, spl, registry, options);
      const stage = builder.finish();
      result.stages.push(stage);
      for (const reason of stage.partialReasons ?? []) reasons.add(reason);
      for (const child of stage.branches) for (const reason of child.partialReasons ?? []) reasons.add(reason);
    }
    result.final = env.fields;
    result.known = env.closed;
    if (reasons.size) result.partialReasons = [...reasons];
    return result;
  }

  // An inherited branch has to suspend its parent at the current stage; a
  // simple postorder tree traversal cannot model appendpipe or foreach.
  const frames = [analyze({ pipeline, scopeId: "root", env: initialEnv() })];
  let completed: FieldTransfer | undefined;
  while (frames.length) {
    const frame = frames.at(-1)!;
    const step = completed ? frame.next(completed) : frame.next();
    if (step.done) {
      completed = step.value;
      frames.pop();
    } else {
      frames.push(analyze(step.value));
      completed = undefined;
    }
  }
  return completed!;
}
