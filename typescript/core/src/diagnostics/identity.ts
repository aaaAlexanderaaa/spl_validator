// Role: Resolve half-open expanded positions to branch-local stages and stable diagnostic identities.
import type { Pipeline } from "../ast.js";
import type { DiagnosticIdentity, ValidationIssue, ValidationResult } from "../models/result.js";
import type { Position } from "../tokens.js";
import { defaultReason } from "./reasons.js";

type Anchor = DiagnosticIdentity & { start: Position; end: Position };

/** A command may contain several disjoint nested pipelines. Do not fall back to line number. */
function locate(ast: Pipeline | null, offset: number, point: boolean) {
  let scopeId = "root", stageIndex = -1;
  while (ast) {
    const commands = ast.commands;
    let lo = 0, hi = commands.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (commands[mid]!.start.offset <= offset) lo = mid + 1;
      else hi = mid;
    }
    const cmd = commands[lo - 1];
    if (!cmd || offset > cmd.end.offset || (!point && offset === cmd.end.offset)) break;
    stageIndex = lo - 1;
    const branches = cmd.subsearches ?? (cmd.subsearch ? [cmd.subsearch] : []);
    const branch = branches.findIndex((s) => s.start.offset < offset && offset < s.end.offset);
    const child = branches[branch]?.pipeline;
    if (!child) break;
    scopeId += `/${stageIndex}:${branch}`;
    stageIndex = -1;
    ast = child;
  }
  return { scopeId, stageIndex };
}

export function identity(anchor: Anchor, ast: Pipeline | null) {
  const { start, end, expandedStart, expandedEnd, profile } = anchor;
  const from = expandedStart ?? start;
  const to = expandedEnd ?? end;
  const at = anchor.scopeId != null && anchor.stageIndex != null ? anchor
    : locate(ast, from.offset, from.offset === to.offset);
  const scopeId = anchor.scopeId ?? at.scopeId ?? "root";
  const stageIndex = anchor.stageIndex ?? at.stageIndex ?? -1;
  return {
    scopeId, stageIndex, stageId: `${scopeId}/s${stageIndex}`,
    start, end, ...(profile ? { profile } : {}),
    ...(expandedStart && expandedEnd ? { expandedStart, expandedEnd } : {}),
  };
}

export function assignIdentities(result: ValidationResult): void {
  for (const issue of result.issues) {
    issue.reasonId ??= defaultReason(issue.code, issue.severity);
    issue.params ??= {};
    issue.profile ??= result.profile;
    Object.assign(issue, identity(issue, result.ast));
  }
  for (const opt of result.optimizations ?? []) {
    opt.reasonId ??= defaultReason(opt.id);
    opt.params ??= {};
    opt.profile ??= result.profile;
    Object.assign(opt, identity(opt, result.ast));
  }
}
