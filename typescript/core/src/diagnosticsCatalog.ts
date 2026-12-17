// Role: Public bilingual presentation and canonical core-level diagnostics over the compatible raw channels.
import type { Pipeline } from "./ast.js";
import type { Position } from "./tokens.js";
import type { DiagnosticIdentity, Severity, ValidationIssue, ValidationResult } from "./models/result.js";
import type { OptimizationAdvice } from "./analyzer/optimizer.js";
import { advice, type Copy } from "./diagnostics/advice.js";
import { chineseCopy } from "./diagnostics/chinese.js";
import { limitCopy } from "./diagnostics/limits.js";
import { groupCards } from "./diagnostics/grouping.js";
import { assignIdentities, identity } from "./diagnostics/identity.js";
import { defaultReason } from "./diagnostics/reasons.js";

export type Locale = "zh-CN" | "en";
export type DiagnosticCategory = "syntax" | "macro" | "field" | "semantic" | "limit" | "lookup" | "style";

export interface PresentedDiagnostic extends DiagnosticIdentity {
  id: string;
  /** Representative legacy rule. The card's codes retain all equivalent subscriptions. */
  ruleId: string;
  severity: Severity;
  category: DiagnosticCategory;
  categoryLabel: string;
  title: string;
  problem: string;
  suggestion?: string;
  stageIndex: number;
  start: Position;
  end: Position;
}

export interface DiagnosticGroup {
  root: PresentedDiagnostic;
  children: PresentedDiagnostic[];
  derivedCount: number;
  rootCauseReason?: string;
  /** All legacy rule IDs that contributed the same fact, not the IDs of derivative findings. */
  codes?: string[];
  /** One review action can reference multiple verified edits (e.g. an eval chain). */
  fixIds?: string[];
}

const LABELS = Object.freeze({
  "zh-CN": Object.freeze({
    syntax: "语法", macro: "宏展开", field: "字段谱系", semantic: "逻辑语义",
    limit: "集群限额", lookup: "查找表", style: "写法与性能",
  }),
  en: Object.freeze({
    syntax: "Syntax", macro: "Macro", field: "Field Lineage", semantic: "Semantics",
    limit: "Limits", lookup: "Lookup Schema", style: "Style & Best Practice",
  }),
});

function categoryOf(code: string, reason: string): DiagnosticCategory {
  if (code.startsWith("MAC") || reason.startsWith("macro.")) return "macro";
  if (code.startsWith("FLD") || code.startsWith("LIN")) return "field";
  if (code.startsWith("LKP")) return "lookup";
  if (code.startsWith("LIM") || reason.startsWith("limit.")) return "limit";
  if (code.startsWith("SEM") || reason === "join.inner" || reason === "source.leadingComment") return "semantic";
  if (code.startsWith("BEST") || code.startsWith("OPT_") || code === "SPL050") return "style";
  return "syntax";
}

function localized(issue: ValidationIssue, reasonId: string, zh: boolean): Copy {
  const params = issue.params ?? {};
  if (reasonId.startsWith("limit.")) return limitCopy(reasonId, params, zh);
  const shared = advice(reasonId, params, zh);
  if (shared) return shared;
  if (zh) return chineseCopy(issue, reasonId);
  if (reasonId === "command.unknown") {
    const command = params.command ?? params.target;
    const profile = issue.profile ? ` (${issue.profile})` : "";
    return [command ? `Unrecognized command: ${command}` : "Unrecognized command",
      `The command is not in the active catalog${profile}. This does not establish support on the target instance.`,
      "Check the spelling or add the custom command definition."];
  }
  const title = issue.message.length > 76 ? `${issue.message.slice(0, 73)}…` : issue.message;
  return [title, issue.message, issue.suggestion ?? ""];
}

export function presentDiagnostic(
  issue: ValidationIssue, index: number, pipeline: Pipeline | null, locale: Locale = "zh-CN",
): PresentedDiagnostic {
  const reasonId = issue.reasonId ?? defaultReason(issue.code, issue.severity);
  const category = categoryOf(issue.code, reasonId);
  const [title, problem, suggestion] = localized(issue, reasonId, locale === "zh-CN");
  return {
    id: `d-${index}`, ruleId: issue.code, severity: issue.severity, reasonId, params: issue.params ?? {},
    category, categoryLabel: LABELS[locale][category],
    title, problem, ...(suggestion ? { suggestion } : {}), ...identity(issue, pipeline),
  };
}

function presentAdvice(
  opt: OptimizationAdvice, index: number, pipeline: Pipeline | null, locale: Locale,
): PresentedDiagnostic {
  const reasonId = opt.reasonId ?? defaultReason(opt.id);
  const category = categoryOf(opt.id, reasonId);
  const zh = locale === "zh-CN";
  return {
    id: `o-${index}`, ruleId: opt.id, severity: "info", reasonId, params: opt.params ?? {},
    category, categoryLabel: LABELS[locale][category], ...identity(opt, pipeline),
    title: zh ? opt.titleZh : opt.titleEn,
    problem: zh ? opt.problemZh : opt.problemEn,
    suggestion: zh ? opt.suggestionZh : opt.suggestionEn,
  };
}

/** Includes optimization-only cards. Do not append raw optimizations to this list. */
export function groupDiagnosticsByRootCause(
  result: ValidationResult, locale: Locale = "zh-CN",
): DiagnosticGroup[] {
  const items = result.issues.map((issue, i) => presentDiagnostic(issue, i, result.ast, locale));
  result.optimizations?.forEach((opt, i) => items.push(presentAdvice(opt, i, result.ast, locale)));
  return groupCards(items, locale === "zh-CN", result.fixes);
}

/** Called after source remapping so that the raw channels and the canonical cards share coordinates. */
export function finalizeDiagnostics(result: ValidationResult): ValidationResult {
  assignIdentities(result);
  result.diagnostics = groupDiagnosticsByRootCause(result);
  return result;
}
