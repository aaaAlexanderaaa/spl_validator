// Role: Filter legacy warning subscriptions by stable intent, including overloaded BEST codes.
import type { ValidationIssue } from "./models/result.js";

export const GROUP_LIMITS = "limits";
export const GROUP_OPTIMIZATION = "optimization";
export const GROUP_STYLE = "style";
export const GROUP_SEMANTIC = "semantic";
export const GROUP_SCHEMA = "schema";
export const GROUP_DIAGNOSTIC = "diagnostic";
export const GROUP_OTHER = "other";

const ALL_GROUPS: readonly string[] = Object.freeze([
  GROUP_LIMITS, GROUP_OPTIMIZATION, GROUP_STYLE, GROUP_SEMANTIC, GROUP_SCHEMA, GROUP_DIAGNOSTIC, GROUP_OTHER,
]);
const OPTIMIZATION = Object.freeze([
  "SPL050", "BEST003", "BEST004", "BEST005", "BEST006", "BEST007", "BEST008", "BEST009",
  "BEST010", "BEST013", "BEST014", "BEST016",
]);
const STYLE = Object.freeze(["BEST001", "BEST002", "BEST011", "BEST012", "BEST015"]);

export interface WarningGroupSummary {
  limits: ValidationIssue[];
  optimization: ValidationIssue[];
  style: ValidationIssue[];
  semantic: ValidationIssue[];
  schema: ValidationIssue[];
  diagnostic: ValidationIssue[];
  other: ValidationIssue[];
}

export function warningGroup(issue: ValidationIssue): keyof WarningGroupSummary {
  const { code, reasonId } = issue;
  if (code.startsWith("LIM")) return GROUP_LIMITS;
  if (code.startsWith("FLD") || code.startsWith("LKP") || code.startsWith("LIN")) return GROUP_SCHEMA;
  if (code.startsWith("SEM")) return GROUP_SEMANTIC;
  if (code === "BEST014" && reasonId === "search.inEmptyItem") return GROUP_STYLE;
  if (OPTIMIZATION.includes(code) || code.startsWith("OPT_")) return GROUP_OPTIMIZATION;
  if (STYLE.includes(code)) return GROUP_STYLE;
  if (code.startsWith("MAC") || code.startsWith("SPL")) return GROUP_DIAGNOSTIC;
  return GROUP_OTHER;
}

export function parseWarningGroups(value: string): Set<string> {
  const raw = value.trim().toLowerCase();
  if (raw === "optimization" || raw === "opt") return new Set([GROUP_LIMITS, GROUP_OPTIMIZATION]);
  if (raw === "all") return new Set(ALL_GROUPS);
  if (raw === "none" || raw === "off") return new Set();
  const out = new Set<string>();
  for (let part of raw.split(",").map((p) => p.trim()).filter(Boolean)) {
    if (part === "opt") part = GROUP_OPTIMIZATION;
    if (part === "diag") part = GROUP_DIAGNOSTIC;
    if (part === "sem") part = GROUP_SEMANTIC;
    if (!ALL_GROUPS.includes(part)) {
      throw new Error(`Unknown warning group '${part}'. Valid groups: ${[...ALL_GROUPS].sort().join(", ")}.`);
    }
    out.add(part);
  }
  return out;
}

export function groupWarnings(warnings: Iterable<ValidationIssue>, enabledGroups: Set<string>): WarningGroupSummary {
  const grouped: WarningGroupSummary = {
    limits: [], optimization: [], style: [], semantic: [], schema: [], diagnostic: [], other: [],
  };
  for (const issue of warnings) {
    const group = warningGroup(issue);
    if (enabledGroups.has(group)) grouped[group].push(issue);
  }
  return grouped;
}
