// Role: Focus+Context graph traversal and interactive bilingual lineage breadcrumb bar for @spl-validator/workbench.
import type { FieldLineageGraph, Locale } from "@spl-validator/core";
import type { FieldLineageIndex } from "./topologyLineage.js";

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function computeConnectedGraph(
  lineage: FieldLineageGraph,
  seedNodeIds: string[],
): { nodes: Set<string>; edges: Set<string> } {
  const visitedNodes = new Set<string>(seedNodeIds);
  const visitedEdges = new Set<string>();

  const upQueue = [...seedNodeIds];
  while (upQueue.length) {
    const cur = upQueue.shift()!;
    for (const e of lineage.edges) {
      if (e.toNodeId === cur) {
        visitedEdges.add(e.id);
        if (!visitedNodes.has(e.fromNodeId)) {
          visitedNodes.add(e.fromNodeId);
          upQueue.push(e.fromNodeId);
        }
      }
    }
  }

  const downQueue = [...seedNodeIds];
  while (downQueue.length) {
    const cur = downQueue.shift()!;
    for (const e of lineage.edges) {
      if (e.fromNodeId === cur) {
        visitedEdges.add(e.id);
        if (!visitedNodes.has(e.toNodeId)) {
          visitedNodes.add(e.toNodeId);
          downQueue.push(e.toNodeId);
        }
      }
    }
  }

  return { nodes: visitedNodes, edges: visitedEdges };
}

export function renderProvenanceBar(
  bar: HTMLElement,
  lineage: FieldLineageGraph | undefined,
  focusedField: string | null,
  onSelectField: (field: string | null) => void,
  locale: Locale = "zh-CN",
  lineageIndex?: FieldLineageIndex,
): void {
  const isZh = locale === "zh-CN";
  if (!lineage || (!lineage.finalFields.length && !(lineageIndex?.allFields.length ?? 0))) {
    bar.innerHTML = `<div class="wb-trace-detail">${isZh ? "尚未解析出输出字段。" : "No output fields resolved."}</div>`;
    return;
  }

  // Prioritize broken LIN001 fields & derived/custom fields over built-in defaults so the strip stays compact
  const defaultSet = new Set(["_time", "_raw", "host", "source", "sourcetype", "index"]);
  const brokenFields = [...new Set(lineage.diagnostics.filter((d) => d.code === "LIN001").map((d) => d.field))];
  const derivedFields = [...new Set(lineage.stages.flatMap((s) => s.writes))].filter((f) => lineage.finalFields.includes(f));
  const quickFields: string[] = [];
  const pushUnique = (f: string) => { if (!quickFields.includes(f)) quickFields.push(f); };
  for (const bf of brokenFields) pushUnique(bf);
  if (focusedField) pushUnique(focusedField);
  for (const df of derivedFields) pushUnique(df);
  for (const f of lineage.finalFields) if (!defaultSet.has(f)) pushUnique(f);
  for (const f of lineage.finalFields) pushUnique(f);

  const chips = quickFields
    .slice(0, 9)
    .map((f) => {
      const isBroken = brokenFields.includes(f);
      return `<button type="button" class="wb-chip${isBroken ? " wb-chip--err" : ""}" data-focus-field="${escHtml(f)}" aria-pressed="${focusedField === f}">${escHtml(f)}${isBroken ? (isZh ? " ·断链" : " ·drop") : ""}</button>`;
    })
    .join("");

  let traceHtml = isZh
    ? `悬停或点击图中任意字段，点亮它的上游来源与下游去向（共 ${lineage.stages.length} 步 · ${lineage.finalFields.length} 个输出字段）。`
    : `Hover or click any field to trace upstream origins & downstream consumers (${lineage.stages.length} stages · ${lineage.finalFields.length} outputs).`;

  if (focusedField && lineageIndex) {
    const tr = lineageIndex.traceField(focusedField);
    const hopChip = (f: string) =>
      `<button type="button" class="wb-chip" style="padding:1px 7px;font-size:11px" data-focus-field="${escHtml(f)}">${escHtml(f)}</button>`;
    const upHtml = tr.upstreamFields.length
      ? `${isZh ? "上游：" : "Upstream: "}${tr.upstreamFields.slice(0, 6).map(hopChip).join(" ")} <span style="color:#94a3b8">→</span> `
      : "";
    const curHtml = `<strong style="color:${tr.brokenAtStage !== null ? "#be123c" : "#0071e3"}">${escHtml(focusedField)}</strong>`;
    const downHtml = tr.downstreamFields.length
      ? ` <span style="color:#94a3b8">→</span> ${isZh ? "下游：" : "Downstream: "}${tr.downstreamFields.slice(0, 6).map(hopChip).join(" ")}`
      : "";
    const statusHtml =
      tr.brokenAtStage !== null
        ? ` · <span style="color:#be123c;font-weight:600">${isZh ? `第 ${tr.brokenAtStage + 1} 步引用了已丢弃字段` : `Broken ref at stage ${tr.brokenAtStage + 1}`}</span>`
        : tr.droppedAtStage !== null
          ? ` · <span style="color:#92400e">${isZh ? `在第 ${tr.droppedAtStage + 1} 步被裁剪` : `Dropped at stage ${tr.droppedAtStage + 1}`}</span>`
          : "";
    traceHtml = `${upHtml}${curHtml}${downHtml}${statusHtml}`;
  } else if (focusedField) {
    const origin = lineage.outputOrigins[focusedField];
    if (origin) {
      const roots = origin.rootFields.map((r) => `<code>${escHtml(r)}</code>`).join(", ") || "—";
      traceHtml = `<strong>${escHtml(focusedField)}</strong> ← ${isZh ? "根源字段：" : "roots: "}${roots}`;
    }
  }

  bar.innerHTML =
    `<div class="wb-chip-row"><span class="wb-label">${isZh ? "字段血缘" : "Lineage"}</span>${chips}${
      focusedField ? `<button type="button" class="wb-btn wb-btn--ghost" data-action="clear-focus">${isZh ? "恢复全景 (Esc)" : "Clear (Esc)"}</button>` : ""
    }</div>` +
    `<div class="wb-trace-detail">${traceHtml}</div>`;

  bar.querySelectorAll<HTMLButtonElement>("[data-focus-field]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const f = btn.dataset.focusField ?? null;
      onSelectField(focusedField === f ? null : f);
    });
  });
  bar.querySelector('[data-action="clear-focus"]')?.addEventListener("click", () => onSelectField(null));
}
