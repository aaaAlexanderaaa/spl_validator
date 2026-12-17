// Role: Project canonical diagnostic groups to one badge on the owning visible stage.
import { groupDiagnosticsByRootCause, type DiagnosticGroup, type ValidationResult } from "@spl-validator/core";

export function isPerformanceCard(group: DiagnosticGroup): boolean {
  return (group.codes ?? [group.root.ruleId]).some(code => code.startsWith("OPT_"));
}

export function stageAdvice(result: ValidationResult) {
  const counts = new Map<number, { err: number; warn: number; opt: number }>();
  for (const group of result.diagnostics ?? groupDiagnosticsByRootCause(result, "en")) {
    const { root } = group;
    const owner = /^root\/(\d+):/.exec(root.scopeId ?? "");
    const stage = owner ? Number(owner[1]) : root.stageIndex;
    if (stage < 0) continue;
    const entry = counts.get(stage) ?? { err: 0, warn: 0, opt: 0 };
    if (root.severity === "error") entry.err++;
    else if (isPerformanceCard(group)) entry.opt++;
    else entry.warn++;
    counts.set(stage, entry);
  }
  return counts;
}
