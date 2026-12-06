// Role: Transitive root-origin provenance resolver for final pipeline output fields.
import type { FieldOriginStep, FieldOriginTrace } from "./lineageTypes.js";

export function buildOriginTraces(
  finalFields: string[],
  finalStage: number,
  history: Map<string, FieldOriginStep[]>,
  externalSources: Map<string, Set<string>>,
): Record<string, FieldOriginTrace> {
  const resolveRoots = (field: string, visited = new Set<string>()): { roots: Set<string>; externals: Set<string> } => {
    const roots = new Set<string>();
    const externals = new Set<string>(externalSources.get(field) ?? []);
    if (visited.has(field)) return { roots, externals };
    visited.add(field);

    const steps = history.get(field);
    if (!steps || !steps.length) {
      roots.add(field);
      return { roots, externals };
    }
    const lastMeaningful = [...steps].reverse().find((s) => s.action !== "passthrough") ?? steps[steps.length - 1]!;
    if (!lastMeaningful.inputs.length) {
      roots.add(field);
      return { roots, externals };
    }
    for (const inp of lastMeaningful.inputs) {
      if (inp === field) {
        const earlier = steps.find((s) => s.stageIndex < lastMeaningful.stageIndex && s.inputs.some((x) => x !== field));
        if (earlier) {
          for (const ei of earlier.inputs) {
            const sub = resolveRoots(ei, new Set(visited));
            sub.roots.forEach((r) => roots.add(r));
            sub.externals.forEach((e) => externals.add(e));
          }
        } else {
          roots.add(field);
        }
      } else {
        const sub = resolveRoots(inp, new Set(visited));
        sub.roots.forEach((r) => roots.add(r));
        sub.externals.forEach((e) => externals.add(e));
      }
    }
    return { roots, externals };
  };

  const out: Record<string, FieldOriginTrace> = {};
  for (const f of finalFields) {
    const { roots, externals } = resolveRoots(f);
    out[f] = {
      field: f,
      rootFields: [...roots].sort(),
      externalSources: [...externals].sort(),
      finalStage,
      steps: history.get(f) ?? [],
    };
  }
  return out;
}
