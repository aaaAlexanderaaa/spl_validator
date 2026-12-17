// Role: Trace only the versions reachable from each output, never a later same-name assignment.
import type { FieldOriginStep, FieldOriginTrace } from "./lineageTypes.js";
import type { FieldMap, FieldValue, FieldWrite, TransferStage } from "./fieldTransferTypes.js";

export interface ValueSource {
  write: FieldWrite;
  stage: TransferStage;
}

function stepFor({ write, stage }: ValueSource): FieldOriginStep {
  return {
    valueId: write.valueId, scopeId: stage.scopeId, stageIndex: stage.index,
    assignmentIndex: write.assignmentIndex, action: write.action, command: stage.command.name,
    inputs: write.inputs.map((i) => i.field),
    inputValueIds: write.inputs.map((i) => i.valueId),
    detail: write.detail ?? write.external,
  };
}

export function buildOriginTraces(
  final: FieldMap,
  finalStage: number,
  sources: ReadonlyMap<string, ValueSource>,
  absent: ReadonlySet<string>,
): Record<string, FieldOriginTrace> {
  const output: Array<[string, FieldOriginTrace]> = [];
  const stepsByValue = new Map<string, FieldOriginStep>();
  for (const [field, value] of final) {
    const roots = new Set<string>();
    const external = new Set<string>();
    const steps: FieldOriginStep[] = [];
    const visited = new Set<string>();
    const stack: Array<[FieldValue, boolean]> = [[value, false]];
    while (stack.length) {
      const [current, done] = stack.pop()!;
      const id = current.valueId;
      const source = sources.get(id);
      if (done && source) {
        const step = stepsByValue.get(id) ?? stepFor(source);
        stepsByValue.set(id, step);
        steps.push(step);
        continue;
      }
      if (visited.has(id)) continue;
      visited.add(id);
      if (!source) {
        if (!absent.has(id)) roots.add(current.field);
        continue;
      }
      const { write } = source;
      if (write.external) external.add(write.external);
      if (!write.inputs.length) roots.add(write.field);
      stack.push([current, true]);
      for (let i = write.inputs.length - 1; i >= 0; i--) stack.push([write.inputs[i]!, false]);
    }
    output.push([field, {
      field, finalStage, steps, rootFields: [...roots].sort(), externalSources: [...external].sort(),
    }]);
  }
  return Object.fromEntries(output);
}
