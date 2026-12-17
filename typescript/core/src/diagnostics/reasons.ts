// Role: Stable default reasons for legacy code-only producers, independent of translated messages.
import type { Severity } from "../models/result.js";

const REASONS: Readonly<Record<string, string>> = Object.freeze({
  SPL001: "command.first", SPL004: "source.unclosedString", SPL005: "source.empty",
  SPL007: "source.invalidChar", SPL008: "command.unexpected", SPL009: "stats.unclosed",
  SPL010: "command.syntax", SPL011: "syntax.expression", SPL012: "command.missingPipe",
  SPL013: "command.unknown", SPL014: "command.required", SPL020: "function.arity",
  SPL021: "function.context", SPL022: "subsearch.empty", SPL023: "function.unknown",
  SPL050: "search.plainText", SPL052: "source.editorFence", SPL053: "macro.expression",
  SPL054: "source.mapPayload", SPL055: "syntax.partial",
  MAC001: "macro.undefined", MAC002: "macro.arity", MAC003: "macro.cycle",
  MAC004: "macro.iseval", MAC005: "macro.validationFailed", MAC006: "macro.validationPartial",
  MAC007: "macro.instanceDepth", MAC008: "macro.budget",
  FLD001: "field.missing", LIN001: "field.dropped", LKP001: "lookup.missingColumn",
  BEST001: "dedup.order", BEST002: "join.inner", BEST003: "transaction.state",
  BEST004: "stats.multiple", BEST005: "sort.beforeHead", BEST006: "limit.sort",
  BEST007: "projection.wildcard", BEST008: "eval.merge", BEST009: "extraction.early",
  BEST010: "subsearch.projection", BEST011: "search.lowerIn", BEST012: "search.lowerNot",
  BEST013: "limit.mvexpand", BEST014: "spath.cost", BEST015: "search.inSeparator",
  BEST016: "search.leadingWildcard",
  LIMSTA: "limit.stats_memory", LIMJOI: "limit.join_subsearch", LIMMVE: "limit.mvexpand",
  LIMSOR: "limit.sort", LIMHEA: "limit.head", LIMTAI: "limit.tail", LIMAPP: "limit.append",
  LIMTRA: "limit.transaction", LIMCOR: "limit.correlate", LIMSUB: "limit.subsearch",
  "SEM-JOI": "join.inner", "SEM-BY": "group.excludes", "SEM-FLT": "events.filter",
  "SEM-WHE": "events.filter", "SEM-REG": "events.filter", "SEM-LOO": "lookup.match",
  "SEM-DED": "dedup.order", "SEM-TRA": "transaction.orphans", "SEM-MAP": "map.cost",
  OPT_MISSING_INDEX: "search.plainText", OPT_WILDCARD_INDEX: "search.wildcardIndex",
  OPT_MISSING_SOURCETYPE: "search.sourcetype", OPT_LEADING_WILDCARD: "search.leadingWildcard",
  OPT_JOIN_ALTERNATIVE: "limit.join_subsearch", OPT_TRANSACTION_COST: "transaction.state",
  OPT_SORT_UNLIMITED: "sort.unlimited", OPT_TABLE_WILDCARD: "projection.wildcard",
  OPT_EARLY_SPATH: "extraction.early", OPT_EARLY_MVEXPAND: "mvexpand.early", OPT_EARLY_REX: "extraction.early",
  OPT_SUBSEARCH_TRUNCATION: "limit.append", OPT_TSTATS_OPPORTUNITY: "stats.indexed",
  OPT_MERGE_EVAL_CHAIN: "eval.merge",
});

export function defaultReason(code: string, severity?: Severity): string {
  if (code === "SPL006") return severity === "error" ? "command.missing" : "command.unknown";
  return Object.hasOwn(REASONS, code) ? REASONS[code]! : `legacy.${code}`;
}
