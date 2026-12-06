// Role: Save-time hook runner and macros.conf change reverse-impact revalidator.
import path from "node:path";
import { validate, buildValidationJsonDict } from "@spl-validator/core";
import type { ProjectContext } from "@spl-validator/core";
import {
  discoverRuleFiles,
  extractRuleFromFile,
  loadMacrosFromPath,
} from "./contextLoader.js";
import type { BatchFileReport } from "./batch.js";

export interface HookOptions {
  changedFile: string;
  repoDir?: string;
  strict?: boolean;
  strictMacros?: boolean;
  warningGroups?: string;
  context?: ProjectContext;
}

export interface HookReport {
  mode: "single_rule" | "macro_reverse_impact" | "skipped";
  changed_file: string;
  changed_macros: string[];
  impacted_macros: string[];
  checked_files: number;
  valid: boolean;
  files: BatchFileReport[];
}

function extractBacktickMacroNames(spl: string): Set<string> {
  const names = new Set<string>();
  const re = /`([^`\r\n]+)`/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(spl)) !== null) {
    const inner = m[1]!.trim();
    if (!inner) continue;
    const paren = inner.indexOf("(");
    const name = (paren === -1 ? inner : inner.slice(0, paren)).trim().toLowerCase();
    if (name) names.add(name);
  }
  return names;
}

/**
 * Compute transitive closure of macros that depend on any macro in `seedNames`.
 */
function computeImpactedMacros(seedNames: Set<string>, context?: ProjectContext): Set<string> {
  const impacted = new Set(seedNames);
  const macros = context?.macros ?? {};
  let grew = true;
  while (grew) {
    grew = false;
    for (const def of Object.values(macros)) {
      const defName = def.name.toLowerCase();
      if (impacted.has(defName)) continue;
      const refs = extractBacktickMacroNames(def.definition);
      for (const r of refs) {
        if (impacted.has(r)) {
          impacted.add(defName);
          grew = true;
          break;
        }
      }
    }
  }
  return impacted;
}

function isMacroDefinitionFile(filePath: string): boolean {
  const base = path.basename(filePath).toLowerCase();
  if (base === "macros.conf") return true;
  const parts = path.resolve(filePath).split(path.sep).map((p) => p.toLowerCase());
  return parts.includes("macros") && (base.endsWith(".yml") || base.endsWith(".yaml") || base.endsWith(".conf"));
}

export function runSaveHook(options: HookOptions): HookReport {
  const resolved = path.resolve(options.changedFile);
  const warningGroups = options.warningGroups ?? "optimization";

  if (isMacroDefinitionFile(resolved)) {
    const changedMacroMap = loadMacrosFromPath(resolved);
    const seedNames = new Set(Object.values(changedMacroMap).map((m) => m.name.toLowerCase()));
    const mergedContext: ProjectContext = {
      ...options.context,
      macros: { ...(options.context?.macros ?? {}), ...changedMacroMap },
    };
    const impactedMacros = computeImpactedMacros(seedNames, mergedContext);
    const repoRoot = options.repoDir ? path.resolve(options.repoDir) : path.dirname(resolved);
    const allRules = discoverRuleFiles(repoRoot);

    const files: BatchFileReport[] = [];
    for (const rule of allRules) {
      const refs = extractBacktickMacroNames(rule.spl);
      let hit = false;
      for (const r of refs) {
        if (impactedMacros.has(r)) {
          hit = true;
          break;
        }
      }
      if (!hit) continue;

      const res = validate(rule.spl, {
        strict: options.strict ?? true,
        strictMacros: options.strictMacros ?? false,
        context: mergedContext,
      });
      const payload = buildValidationJsonDict(res, res.ast, { warningGroups });
      const errors = (payload.errors as BatchFileReport["errors"]) ?? [];
      const warnings = (payload.warnings as BatchFileReport["warnings"]) ?? [];
      files.push({
        file: rule.relPath,
        ...(rule.ruleName ? { rule_name: rule.ruleName } : {}),
        valid: Boolean(payload.valid),
        error_count: errors.length,
        warning_count: warnings.length,
        errors,
        warnings,
      });
    }

    return {
      mode: "macro_reverse_impact",
      changed_file: options.changedFile,
      changed_macros: [...seedNames].sort(),
      impacted_macros: [...impactedMacros].sort(),
      checked_files: files.length,
      valid: files.every((f) => f.valid),
      files,
    };
  }

  const rule = extractRuleFromFile(resolved, options.repoDir);
  if (!rule) {
    return {
      mode: "skipped",
      changed_file: options.changedFile,
      changed_macros: [],
      impacted_macros: [],
      checked_files: 0,
      valid: true,
      files: [],
    };
  }

  const res = validate(rule.spl, {
    strict: options.strict ?? true,
    strictMacros: options.strictMacros ?? false,
    context: options.context,
  });
  const payload = buildValidationJsonDict(res, res.ast, { warningGroups });
  const errors = (payload.errors as BatchFileReport["errors"]) ?? [];
  const warnings = (payload.warnings as BatchFileReport["warnings"]) ?? [];
  const entry: BatchFileReport = {
    file: rule.relPath,
    ...(rule.ruleName ? { rule_name: rule.ruleName } : {}),
    valid: Boolean(payload.valid),
    error_count: errors.length,
    warning_count: warnings.length,
    errors,
    warnings,
  };

  return {
    mode: "single_rule",
    changed_file: options.changedFile,
    changed_macros: [],
    impacted_macros: [],
    checked_files: 1,
    valid: entry.valid,
    files: [entry],
  };
}
