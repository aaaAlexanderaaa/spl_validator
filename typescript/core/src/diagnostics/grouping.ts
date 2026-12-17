// Role: Coalesce equivalent facts, then fold only explicit field dependencies into scoped cards.
import type { DiagnosticGroup, PresentedDiagnostic } from "../diagnosticsCatalog.js";
import type { Severity } from "../models/result.js";
import type { AutoFixEdit } from "../analyzer/autofix.js";

const rank = (s: Severity) => s === "error" ? 0 : s === "warning" ? 1 : 2;

function keyOf(d: PresentedDiagnostic): string {
  const params = d.params ?? {};
  // LIN and strict schema/sequence checks can prove the same dropped read.
  // Display hints (like available columns) are not separate field identities.
  const dropped = params.field && params.dropStageIndex != null &&
    ["field.dropped", "sequence.raw", "sequence.bin"].includes(d.reasonId ?? "");
  const keys = dropped ? ["field", "dropStageIndex", "droppedByCommand"]
    : Object.keys(params).filter((k) => params[k] !== undefined).sort();
  return JSON.stringify([
    d.scopeId, d.stageIndex, dropped ? "field.dropped" : d.reasonId,
    d.start.offset, d.end.offset, d.expandedStart?.offset, d.expandedEnd?.offset,
    keys.map((k) => [k, params[k]]),
    d.reasonId?.startsWith("legacy.") ? d.id : undefined,
  ]);
}

// Never let an advisory replace an error. Prefer the card carrying a precise limit or semantics.
// BEST013 is the legacy link for the combined batch-memory card.
function priority(d: PresentedDiagnostic): number {
  return 4 * rank(d.severity) + (d.ruleId === "BEST013" ? 0
    : d.category === "limit" || d.category === "semantic" ? 1 : 2);
}

function combine(items: PresentedDiagnostic[]): DiagnosticGroup[] {
  const groups = new Map<string, DiagnosticGroup>();
  for (const d of items) {
    const key = keyOf(d);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { root: d, children: [], derivedCount: 0, codes: [d.ruleId] });
    } else {
      if (!group.codes!.includes(d.ruleId)) group.codes!.push(d.ruleId);
      if (priority(d) < priority(group.root)) group.root = d;
    }
  }
  return [...groups.values()];
}

function collapseFields(items: PresentedDiagnostic[], zh: boolean): DiagnosticGroup {
  const first = items[0]!;
  const refs = items.flatMap((d) => d.params?.fields ?? (d.params?.field ? [d.params.field] : []));
  const fields = [...new Set(refs)];
  const count = items.length;
  const known = items.every((d) => d.params?.fields?.length || d.params?.field);
  const title = zh
    ? known ? `${fields.length} 个字段待核对，共 ${refs.length} 次引用` : `${count} 处字段引用待核对`
    : known ? `Review ${fields.length} distinct field(s) across ${refs.length} references` : `Review ${count} field diagnostics`;
  const root: PresentedDiagnostic = {
    ...first, id: `fields-${first.id}`, reasonId: "field.summary", title,
    params: {
      count, ...(known ? { fields, fieldCount: fields.length, referenceCount: refs.length } : {}),
    },
    problem: zh ? "这些字段在当前目录或上游数据中没有明确来源。" : "These fields have no confirmed source in the current catalog or upstream data.",
    suggestion: zh ? "逐项核对字段名、输入目录和上游命令。" : "Check each field against the input catalog and prior stages.",
  };
  return { root, children: items, derivedCount: count, codes: [first.ruleId] };
}

function foldDependencies(groups: DiagnosticGroup[], zh: boolean): DiagnosticGroup[] {
  const macros = new Map<string, DiagnosticGroup | null>();
  const fields = new Map<string, PresentedDiagnostic[]>();
  for (const g of groups) {
    const { ruleId, stageId } = g.root;
    if (!stageId || !["MAC001", "MAC002", "MAC004", "MAC005", "MAC007", "MAC008"].includes(ruleId)) continue;
    // No guessing if more than one unresolved call could have produced the field.
    macros.set(stageId, macros.has(stageId) ? null : g);
  }
  const out: DiagnosticGroup[] = [];
  for (const group of groups) {
    const d = group.root;
    if (d.ruleId !== "FLD001" || d.reasonId === "field.dropped") {
      out.push(group);
      continue;
    }
    const prior = d.params?.unknownStageIndex;
    const macro = prior != null && prior >= 0 && prior < d.stageIndex
      ? macros.get(`${d.scopeId}/s${prior}`) : undefined;
    if (macro && rank(macro.root.severity) <= rank(d.severity)) {
      macro.children.push(d);
      macro.derivedCount = macro.children.length;
      macro.rootCauseReason = zh ? "以下字段的来源取决于该宏的输出。" : "These field origins depend on this macro's output.";
      continue;
    }
    const key = JSON.stringify([d.scopeId, d.severity, d.reasonId, prior]);
    if (!fields.has(key)) fields.set(key, []);
    fields.get(key)!.push(d);
  }
  for (const items of fields.values()) {
    if (items.length >= 3) out.push(collapseFields(items, zh));
    else for (const d of items) out.push({ root: d, children: [], derivedCount: 0, codes: [d.ruleId] });
  }
  return out;
}

export function groupCards(items: PresentedDiagnostic[], zh: boolean, fixes?: AutoFixEdit[]): DiagnosticGroup[] {
  const groups = foldDependencies(combine(items), zh);
  if (fixes?.length) {
    for (const group of groups) {
      const { start, end } = group.root;
      const ids = fixes.filter((fix) => group.codes?.includes(fix.ruleCode)
        && start.offset <= fix.startOffset && end.offset >= fix.endOffset).map((f) => f.id);
      if (ids.length) group.fixIds = ids;
    }
  }
  return groups.sort((a, b) => rank(a.root.severity) - rank(b.root.severity)
    || a.root.start.offset - b.root.start.offset
    || (a.root.expandedStart?.offset ?? 0) - (b.root.expandedStart?.offset ?? 0));
}
