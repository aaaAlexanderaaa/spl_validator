// Role: Pure HTML template builder for tactile React-Flow/n8n-style spatial SPL topology cards and branch pills.
import type { Locale } from "@spl-validator/core";
import type { FieldChipData, GateClauseGroup, TopologyRow, TopologyTheme } from "./topologyTypes.js";
import { buildDisplayFilterTree, formatDisplayFormula } from "./filterTreeLogic.js";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export const THEME_PORT_COLOR: Record<TopologyTheme, string> = {
  source: "#6366f1",
  rename: "#8b5cf6",
  eval: "#10b981",
  filter: "#0284c7",
  stats: "#d97706",
  table: "#d97706",
  join: "#4f46e5",
  utility: "#64748b",
  error: "#e11d48",
};

const ICONS: Record<TopologyTheme, string> = {
  source: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><ellipse cx="8" cy="4" rx="5.5" ry="2.2"/><path d="M2.5 4v4c0 1.2 2.5 2.2 5.5 2.2s5.5-1 5.5-2.2V4M2.5 8v4c0 1.2 2.5 2.2 5.5 2.2s5.5-1 5.5-2.2V8"/></svg>`,
  rename: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 8h11m-3-3 3 3-3 3"/></svg>`,
  eval: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4.5 12.5c1 0 1.6-.7 1.9-2.2l1-4.8C7.7 4 8.3 3.5 9.3 3.5h1M4.5 7.5h4.2M10.2 8.5l3 3.5m0-3.5-3 3.5"/></svg>`,
  filter: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M2.2 3.2h11.6L9.4 8.5v4l-2.8 1.2V8.5L2.2 3.2z"/></svg>`,
  stats: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 3.5H4l4.5 4.5L4 12.5h8.5"/></svg>`,
  table: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2.2" y="3" width="11.6" height="10" rx="2"/><path d="M2.2 6.5h11.6M6.5 6.5V13M10.5 6.5V13"/></svg>`,
  join: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="6" cy="8" r="3.8"/><circle cx="10" cy="8" r="3.8"/></svg>`,
  utility: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2.2 1.3"/></svg>`,
  error: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="8" cy="8" r="5.6"/><path d="M8 5v3.6M8 11.2h.01"/></svg>`,
};

function chipHtml(c: FieldChipData, isZh: boolean): string {
  const cls = [
    "tp-fchip",
    c.health === "dropped"
      ? "tp-fchip--dropped"
      : c.health === "unregistered"
        ? "tp-fchip--unreg"
        : c.role === "out"
          ? "tp-fchip--out"
          : c.role === "key"
            ? "tp-fchip--key"
            : "",
  ].filter(Boolean).join(" ");
  const healthBadge =
    c.health === "dropped"
      ? `<span class="tp-health-tag">${esc(c.dropHint ? `${c.dropHint} ${isZh ? "已丢弃" : "dropped"}` : isZh ? "已丢弃" : "dropped")}</span>`
      : c.health === "unregistered"
        ? `<span class="tp-health-tag">${isZh ? "未登记" : "unreg"}</span>`
        : "";
  const label = c.prefix ? `${c.prefix} ${c.field}` : c.field;
  return `<button type="button" class="${cls}" data-fchip="${esc(c.field)}" title="${esc(c.field)}">${esc(label)}${healthBadge}</button>`;
}

function diagButtonsHtml(row: TopologyRow, isZh: boolean): string {
  const parts: string[] = [];
  if (row.errors > 0) {
    parts.push(`<button type="button" class="tp-diag-btn tp-diag-btn--err" data-open-diag="${row.primaryStageIndex}">${row.errors} ${isZh ? "错误" : "err"}</button>`);
  }
  if (row.warnings > 0) {
    parts.push(`<button type="button" class="tp-diag-btn" data-open-diag="${row.primaryStageIndex}">${row.warnings} ${isZh ? "提醒" : "warn"}</button>`);
  }
  if (row.optimizations > 0) {
    parts.push(`<button type="button" class="tp-diag-btn tp-diag-btn--opt" data-open-diag="${row.primaryStageIndex}">${row.optimizations} ${isZh ? "优化" : "opt"}</button>`);
  }
  return parts.join("");
}

function cardHeadHtml(row: TopologyRow, isZh: boolean, extraRight = ""): string {
  const macroPill = row.macro
    ? `<span class="tp-macro-pill${row.macro.status !== "expanded" ? " tp-macro-pill--err" : ""}" title="${esc(row.macro.definition ?? (isZh ? "未定义宏" : "Undefined macro"))}">${esc(row.macro.rawCall)}${row.macro.status !== "expanded" ? (isZh ? " ⚠未定义" : " ⚠undef") : ""}</span>`
    : "";
  return (
    `<div class="tp-head">` +
    `<span class="tp-icon tp-icon--${row.theme}">${ICONS[row.theme]}</span>` +
    `<div class="tp-title-col">` +
    `<div class="tp-cmd-row">` +
    `<span class="tp-cmd">${esc(row.command)}</span>` +
    macroPill +
    diagButtonsHtml(row, isZh) +
    extraRight +
    `<span class="tp-line-tag">L${row.origLine}</span>` +
    `</div>` +
    (row.subtitle ? `<span class="tp-sub">${esc(row.subtitle)}</span>` : "") +
    `</div>` +
    `</div>`
  );
}

function gatePillHtml(item: GateClauseGroup["items"][number], isZh: boolean, portAttr = ""): string {
  const cls = `tp-pill ${item.negated ? "tp-pill--not" : "tp-pill--filter"}`;
  const notTag = item.negated ? `<span class="tp-op-pill tp-op-pill--not">${isZh ? "排除" : "NOT"}</span>` : "";
  const nnTag = item.implicitNotNull ? `<span class="tp-health-tag" title="${isZh ? "search 中的 != 会排除字段缺失事件" : "!= in search excludes missing-field events"}">${isZh ? "含非空" : "non-null"}</span>` : "";
  return (
    `<button type="button" class="${cls}" ${portAttr} data-gate-leaf="${esc(item.id)}"` +
    (item.field ? ` data-fchip="${esc(item.field)}"` : "") +
    (item.origStart !== undefined ? ` data-span-s="${item.origStart}" data-span-e="${item.origEnd ?? item.origStart}"` : "") +
    ` title="${esc(item.fullText ?? item.text)}">` +
    (portAttr ? `<span class="tp-port tp-port--l" data-p="${esc(item.id)}-l" style="border-color:#0284c7"></span><span class="tp-port tp-port--r" data-p="${esc(item.id)}-r" style="border-color:#0284c7"></span>` : "") +
    `${notTag}<span class="tp-pill-txt">${esc(item.text)}</span>${nnTag}` +
    `</button>`
  );
}

const SOURCE_SCOPE_FIELDS = new Set(["index", "sourcetype", "source", "host", "name", "eventtype"]);

function renderGateGroupHtml(gg: GateClauseGroup, isZh: boolean): string {
  const cmt = gg.comment ? `<span class="tp-comment-tag"># ${esc(gg.comment)}</span>` : "";
  if (gg.op === "or" && gg.items.length > 1) {
    return `<div class="tp-gate-or-box">${cmt}<span class="tp-sub" style="font-weight:600;color:#0369a1">OR</span>${gg.items.map((it) => gatePillHtml(it, isZh)).join("")}</div>`;
  }
  if ((gg.op === "not_and" || gg.op === "not_or") && gg.items.length >= 1) {
    const isAnd = gg.op === "not_and";
    const hdr = isAnd
      ? (isZh ? `排除 · 同时满足以下 ${gg.items.length} 项则剔除` : `Exclude when ALL ${gg.items.length} match`)
      : (isZh ? `排除 · 命中任一项则剔除` : `Exclude if ANY matches`);
    const joiner = `<span class="tp-op-pill tp-op-pill--not">${isAnd ? "AND" : "OR"}</span>`;
    return (
      `<div class="tp-gate-not-box">` +
      `<div class="tp-gate-not-head"><span class="tp-op-pill tp-op-pill--not">${esc(hdr)}</span>${cmt}</div>` +
      `<div class="tp-gate-series">${gg.items.map((it) => gatePillHtml(it, isZh)).join(joiner)}</div>` +
      `</div>`
    );
  }
  return `${cmt}${gg.items.map((it) => gatePillHtml(it, isZh)).join("")}`;
}

function renderComplexSourceLanes(groups: GateClauseGroup[], isZh: boolean): string {
  const scope: GateClauseGroup[] = [];
  const matches: GateClauseGroup[] = [];
  const excludes: GateClauseGroup[] = [];
  for (const gg of groups) {
    const isEx = gg.op === "not" || gg.op === "not_and" || gg.op === "not_or";
    const f0 = gg.items[0]?.field?.toLowerCase();
    const isScope = gg.op === "single" && gg.items.length === 1 && !gg.items[0]?.negated && f0 && SOURCE_SCOPE_FIELDS.has(f0);
    if (isScope) scope.push(gg);
    else if (isEx) excludes.push(gg);
    else matches.push(gg);
  }
  const exPreview = excludes.slice(0, 3);
  const exRemain = excludes.length - exPreview.length;

  const scopeHtml = scope.length
    ? `<div class="tp-src-lane"><span class="tp-lane-lbl tp-lane-lbl--scope">${isZh ? "范围" : "Scope"}</span><div class="tp-chip-wrap">${scope.map((g) => gatePillHtml(g.items[0]!, isZh)).join("")}</div></div>`
    : "";
  const matchHtml = matches.length
    ? `<div class="tp-src-lane"><span class="tp-lane-lbl tp-lane-lbl--match">${isZh ? "命中" : "Match"}</span><div class="tp-src-items">${matches.map((g) => renderGateGroupHtml(g, isZh)).join("")}</div></div>`
    : "";
  const exItemsHtml = exPreview
    .map((g) => {
      if (g.op === "not_and" || g.op === "not_or") {
        const join = g.op === "not_and" ? " AND " : " OR ";
        const txt = g.items.map((it) => it.text).join(join);
        const s = g.items[0]?.origStart;
        const e = g.items[g.items.length - 1]?.origEnd ?? s;
        return `<button type="button" class="tp-pill tp-pill--not" data-gate-leaf="${esc(g.id)}"${s !== undefined ? ` data-span-s="${s}" data-span-e="${e}"` : ""} title="${esc(txt)}"><span class="tp-op-pill tp-op-pill--not">${isZh ? "排除" : "NOT"}</span><span class="tp-pill-txt">${esc(txt)}</span></button>`;
      }
      return gatePillHtml(g.items[0]!, isZh);
    })
    .join("");
  const exHtml = excludes.length
    ? `<div class="tp-src-lane"><span class="tp-lane-lbl tp-lane-lbl--exclude">${isZh ? `排除 (${excludes.length})` : `Drop (${excludes.length})`}</span><div class="tp-src-items">${exItemsHtml}${exRemain > 0 ? `<button type="button" class="tp-mini-btn tp-mini-btn--accent" data-open-filter-tree="-1">${isZh ? `+ 还有 ${exRemain} 条排除 · 查看全景 →` : `+ ${exRemain} more · View all →`}</button>` : ""}</div></div>`
    : "";
  return `<div class="tp-src-lanes">${scopeHtml}${matchHtml}${exHtml}</div>`;
}

function inlineFilterDetailsHtml(row: TopologyRow, isZh: boolean): string {
  const fs = row.filterStage;
  if (!fs) return "";
  const locale: Locale = isZh ? "zh-CN" : "en";
  const keepFormula = formatDisplayFormula(buildDisplayFilterTree(fs.root, fs.mode, "keep", locale));
  const dropFormula = formatDisplayFormula(buildDisplayFilterTree(fs.root, fs.mode, "drop", locale));
  return (
    `<div class="tp-filter-inline" data-filter-detail="${row.primaryStageIndex}" hidden>` +
    `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px">` +
    `<span style="color:#0369a1;font-weight:600">${esc(fs.mode === "search" ? "search · NOT > OR > AND" : "where · NOT > AND > OR")}</span>` +
    `<div style="display:inline-flex;gap:4px">` +
    `<button type="button" class="tp-mini-btn" data-open-filter-tree="-1">${isZh ? "全部全景" : "All Filters"}</button>` +
    `<button type="button" class="tp-mini-btn" data-open-filter-tree="${row.primaryStageIndex}">${isZh ? "本段试算 →" : "Simulate →"}</button>` +
    `</div></div>` +
    `<div style="color:#065f46;font-family:var(--spl-font-mono);font-size:11px"><strong>${isZh ? "放行：" : "Keep: "}</strong>${esc(keepFormula)}</div>` +
    `<div style="color:#991b1b;font-family:var(--spl-font-mono);font-size:11px"><strong>${isZh ? "拦截：" : "Drop: "}</strong>${esc(dropFormula)}</div>` +
    `</div>`
  );
}

function droppedDetailsHtml(dropped: string[] | undefined, isZh: boolean): string {
  if (!dropped?.length) return "";
  return (
    `<details class="tp-drop-details">` +
    `<summary>${isZh ? `丢弃 ${dropped.length} 个上游字段` : `Drops ${dropped.length} upstream fields`}</summary>` +
    `<div class="tp-chip-wrap" style="margin-top:5px">${dropped.map((f) => `<button type="button" class="tp-fchip tp-fchip--dropped" data-fchip="${esc(f)}">${esc(f)}</button>`).join("")}</div>` +
    `</details>`
  );
}

export function renderTopologyRowHtml(row: TopologyRow, index: number, total: number, isZh: boolean, highlightedStage: number | null): string {
  const portColor = THEME_PORT_COLOR[row.theme];
  const topPort = index > 0 ? `<span class="tp-port tp-port--t" data-p="${row.id}-t" style="border-color:${portColor}"></span>` : "";
  const botPort = index < total - 1 ? `<span class="tp-port tp-port--b" data-p="${row.id}-b" style="border-color:${portColor}"></span>` : "";
  const isSel = highlightedStage !== null && row.memberStages.includes(highlightedStage);
  const selCls = isSel ? " is-selected" : "";
  const errCls = row.theme === "error" ? " tp-card--error" : "";
  const stagesAttr = row.memberStages.join(",");

  // 1. Eval DAG fan-out & convergence
  if (row.kind === "eval_dag" && row.evalLayers?.length) {
    const layers = row.evalLayers;
    const expandBtn = row.foldGroupId
      ? `<button type="button" class="tp-mini-btn" data-toggle-fold="${esc(row.foldGroupId)}">${isZh ? "逐行展开" : "Expand"}</button>`
      : "";
    const leftCard =
      `<article class="tp-card tp-card--spine${selCls}${errCls}" data-card="${row.id}" data-stages="${stagesAttr}" data-span-s="${row.origStart}" data-span-e="${row.origEnd}">` +
      `${topPort}${botPort}` +
      `<span class="tp-port tp-port--r" data-p="${row.id}-out" style="border-color:${portColor}"></span>` +
      cardHeadHtml(row, isZh, expandBtn) +
      (row.inputs.length
        ? `<div class="tp-body"><div class="tp-chip-wrap"><span class="tp-sub">${isZh ? "依赖" : "in"}</span>${row.inputs.slice(0, 4).map((c) => chipHtml(c, isZh)).join("")}</div></div>`
        : "") +
      `</article>`;

    const layerCols = layers
      .map((layer, li) => {
        const isMergeCol = li > 0 && li === layers.length - 1;
        return (
          `<div class="tp-fan-col" data-eval-layer="${li}">` +
          layer
            .map(
              (b) =>
                `<button type="button" class="tp-pill ${isMergeCol ? "tp-pill--merge" : "tp-pill--eval"}" data-branch-id="${esc(b.id)}" data-stages="${b.stageIndex}" data-fchip="${esc(b.targetField)}" data-span-s="${b.origStart}" data-span-e="${b.origEnd}" title="${esc(`${b.targetField} = ${b.jsonPreview ?? b.exprFull}`)}">` +
                `<span class="tp-port tp-port--l" data-p="${esc(b.id)}-l" style="border-color:#10b981"></span>` +
                (li < layers.length - 1 ? `<span class="tp-port tp-port--r" data-p="${esc(b.id)}-r" style="border-color:#10b981"></span>` : "") +
                `<span>+ ${esc(b.targetField)}</span>` +
                (isMergeCol ? "" : `<span class="tp-pill-sub">${esc(b.exprShort)}</span>`) +
                `</button>`,
            )
            .join("") +
          `</div>`
        );
      })
      .join("");

    return `<div class="tp-row" data-row="${row.id}" data-stages="${stagesAttr}">${leftCard}${layerCols}</div>`;
  }

  // 2. Single-OR fan-out filter gate (clean curved railroad!)
  if (row.kind === "filter_gate" && row.gateGroups?.length === 1 && row.gateGroups[0]!.op === "or" && row.gateGroups[0]!.items.length >= 2) {
    const grp = row.gateGroups[0]!;
    const detailBtn = `<button type="button" class="tp-mini-btn" data-toggle-filter="${row.primaryStageIndex}">${isZh ? "保留/排除" : "Keep/Drop"}</button>`;
    const leftCard =
      `<article class="tp-card tp-card--spine${selCls}${errCls}" data-card="${row.id}" data-stages="${stagesAttr}" data-span-s="${row.origStart}" data-span-e="${row.origEnd}">` +
      `${topPort}${botPort}` +
      `<span class="tp-port tp-port--r" data-p="${row.id}-out" style="border-color:${portColor}"></span>` +
      cardHeadHtml(row, isZh, detailBtn) +
      inlineFilterDetailsHtml(row, isZh) +
      `</article>`;
    const branchCol =
      `<div class="tp-fan-col" data-or-branches="${row.id}">` +
      grp.items.map((it) => gatePillHtml(it, isZh, `data-or-leaf="${esc(it.id)}"`)).join("") +
      `</div>`;
    const mergeTag =
      `<div style="position:relative;display:inline-flex;align-items:center">` +
      `<span class="tp-op-pill" style="position:relative;padding:4px 10px" data-or-merge="${row.id}">` +
      `<span class="tp-port tp-port--l" data-p="${row.id}-ml" style="border-color:#0284c7"></span>` +
      `${isZh ? "任一满足 (OR)" : "Any (OR)"}` +
      `</span></div>`;
    return `<div class="tp-row" data-row="${row.id}" data-stages="${stagesAttr}">${leftCard}${branchCol}${mergeTag}</div>`;
  }

  // 3. Tributary row (join / append / subsearch)
  if (row.kind === "tributary" && row.tributary) {
    const t = row.tributary;
    const leftCard =
      `<article class="tp-card tp-card--spine${selCls}${errCls}" data-card="${row.id}" data-stages="${stagesAttr}" data-span-s="${row.origStart}" data-span-e="${row.origEnd}">` +
      `${topPort}${botPort}` +
      `<span class="tp-port tp-port--r" data-p="${row.id}-out" style="border-color:${portColor}"></span>` +
      cardHeadHtml(row, isZh) +
      (t.joinKeys.length ? `<div class="tp-body"><div class="tp-chip-wrap"><span class="tp-sub">key</span>${t.joinKeys.map((k) => chipHtml(k, isZh)).join("")}</div></div>` : "") +
      `</article>`;
    const tribCard =
      `<div class="tp-trib${t.kind === "subsearch" ? " tp-trib--dashed" : ""}" data-trib="${row.id}" data-stages="${stagesAttr}">` +
      `<span class="tp-port tp-port--l" data-p="${row.id}-tl" style="border-color:#4f46e5"></span>` +
      `<div class="tp-cmd-row" style="margin-bottom:4px"><span class="tp-op-pill" style="background:#eef2ff;color:#3730a3;border-color:#c7d2fe">${esc(isZh ? "子搜索支流" : "Subsearch")}</span>` +
      (t.innerCommands.length ? `<span class="tp-sub">${esc(t.innerCommands.join(" | "))}</span>` : "") +
      `</div>` +
      `<div class="tp-expr-hint" style="max-width:236px;white-space:normal" title="${esc(t.snippet)}">${esc(t.snippet)}</div>` +
      `</div>`;
    return `<div class="tp-row" data-row="${row.id}" data-stages="${stagesAttr}">${leftCard}${tribCard}</div>`;
  }

  // 4. Compact slim row (bin, sort, convert, fillnull, head, tail, pass-through search *)
  if (row.kind === "compact") {
    return (
      `<div class="tp-row" data-row="${row.id}" data-stages="${stagesAttr}">` +
      `<article class="tp-card tp-card--compact${selCls}${errCls}" data-card="${row.id}" data-stages="${stagesAttr}" data-span-s="${row.origStart}" data-span-e="${row.origEnd}">` +
      `${topPort}${botPort}` +
      `<div class="tp-head">` +
      `<span class="tp-icon tp-icon--${row.theme}">${ICONS[row.theme]}</span>` +
      `<span class="tp-cmd">${esc(row.command)}</span>` +
      (row.macro ? `<span class="tp-macro-pill" title="${esc(row.macro.definition ?? "")}">${esc(row.macro.rawCall)}</span>` : "") +
      (row.compactDetail ? `<span class="tp-compact-code" title="${esc(row.compactDetail)}">${esc(row.compactDetail)}</span>` : "") +
      diagButtonsHtml(row, isZh) +
      `<span class="tp-line-tag">L${row.origLine}</span>` +
      `</div>` +
      `</article></div>`
    );
  }

  // 5. Standard rich cards (source, filter_gate AND/compound, transform, stats, projection)
  let bodyHtml = "";
  let headExtra = "";

  if (row.kind === "source") {
    const defBox = row.macro?.definition ? `<div class="tp-macro-def" title="${esc(row.macro.definition)}">${esc(row.macro.definition)}</div>` : "";
    const ggs = row.gateGroups ?? [];
    const exCount = ggs.filter((g) => g.op === "not" || g.op === "not_and" || g.op === "not_or").length;
    const hasLargeIn = ggs.some((g) => g.items.some((it) => (it.inCount ?? 0) > 6));
    const isComplex = ggs.length > 4 || exCount >= 2 || hasLargeIn;
    if (isComplex) {
      headExtra = `<button type="button" class="tp-mini-btn tp-mini-btn--accent" data-open-filter-tree="-1">${isZh ? "过滤全景 →" : "All Filters →"}</button>`;
    }
    const gateRow = ggs.length
      ? isComplex
        ? renderComplexSourceLanes(ggs, isZh)
        : `<div class="tp-gate-series">${ggs.map((gg) => renderGateGroupHtml(gg, isZh)).join(`<span class="tp-op-pill">AND</span>`)}</div>`
      : "";
    const byRow = row.byKeys?.length
      ? `<div class="tp-chip-wrap"><span class="tp-op-pill" style="background:#eef2ff;color:#3730a3;border-color:#c7d2fe">BY</span>${row.byKeys.map((k) => chipHtml(k, isZh)).join("")}</div>`
      : "";
    const mapRows = row.mappings.map((m) => `<div class="tp-map-row">${m.exprShort ? `<span class="tp-expr-hint">${esc(m.exprShort)}</span>` : ""}<span class="tp-arrow">→</span>${chipHtml(m.output, isZh)}</div>`).join("");
    bodyHtml = defBox || gateRow || byRow || mapRows ? `<div class="tp-body">${defBox}${gateRow}${byRow}${mapRows}</div>` : "";
  } else if (row.kind === "filter_gate" && row.gateGroups) {
    headExtra = `<button type="button" class="tp-mini-btn" data-toggle-filter="${row.primaryStageIndex}">${isZh ? "保留/排除" : "Keep/Drop"}</button>`;
    const stageComment = row.filterStage?.comment ? `<div class="tp-comment-tag"># ${esc(row.filterStage.comment)}</div>` : "";
    const seriesHtml = row.gateGroups.map((gg) => renderGateGroupHtml(gg, isZh)).join(`<span class="tp-op-pill">AND</span>`);
    bodyHtml = `<div class="tp-body">${stageComment}<div class="tp-gate-series">${seriesHtml}</div>${inlineFilterDetailsHtml(row, isZh)}</div>`;
  } else if (row.kind === "transform") {
    if (row.mappings.length >= 6) {
      const renderGridCell = (m: TopologyRow["mappings"][number]) =>
        `<div class="tp-eval-cell">` +
        chipHtml(m.output, isZh) +
        (m.exprShort ? `<span class="tp-eval-val" title="${esc(m.jsonPreview ?? m.exprFull ?? m.exprShort)}">${esc(m.exprShort)}</span>` : "") +
        `</div>`;
      const visible = row.mappings.slice(0, 8);
      const extra = row.mappings.slice(8);
      const gridHtml = `<div class="tp-eval-grid">${visible.map(renderGridCell).join("")}</div>`;
      const moreHtml = extra.length
        ? `<details class="tp-drop-details" style="color:#475569"><summary>${isZh ? `展开其余 ${extra.length} 个赋值字段` : `Show ${extra.length} more fields`}</summary><div class="tp-eval-grid" style="margin-top:6px">${extra.map(renderGridCell).join("")}</div></details>`
        : "";
      const readsHtml = row.inputs.length
        ? `<details class="tp-drop-details" style="color:#0369a1"><summary>${isZh ? `读取 ${row.inputs.length} 个上游字段` : `Reads ${row.inputs.length} upstream fields`}</summary><div class="tp-chip-wrap" style="margin-top:5px">${row.inputs.map((c) => chipHtml(c, isZh)).join("")}</div></details>`
        : "";
      bodyHtml = `<div class="tp-body">${gridHtml}${moreHtml}${readsHtml}</div>`;
    } else {
      const rowsHtml = row.mappings
        .map(
          (m) =>
            `<div class="tp-map-row">` +
            (m.inputs.length ? m.inputs.map((inp) => chipHtml(inp, isZh)).join("") + `<span class="tp-arrow">→</span>` : "") +
            chipHtml(m.output, isZh) +
            (m.exprShort ? `<span class="tp-expr-hint" title="${esc(m.jsonPreview ?? m.exprFull ?? m.exprShort)}">${esc(m.exprShort)}</span>` : "") +
            `</div>`,
        )
        .join("");
      bodyHtml = rowsHtml ? `<div class="tp-body">${rowsHtml}</div>` : "";
    }
  } else if (row.kind === "stats") {
    const byRow = row.byKeys?.length
      ? `<div class="tp-chip-wrap"><span class="tp-op-pill" style="background:#eef2ff;color:#3730a3;border-color:#c7d2fe">BY</span>${row.byKeys.map((k) => chipHtml(k, isZh)).join("")}</div>`
      : "";
    const aggRows = row.mappings
      .map(
        (m) =>
          `<div class="tp-map-row">` +
          (m.inputs.length ? m.inputs.map((inp) => chipHtml(inp, isZh)).join("") : "") +
          (m.exprShort ? `<span class="tp-expr-hint">${esc(m.exprShort)}</span>` : "") +
          `<span class="tp-arrow">→</span>` +
          chipHtml(m.output, isZh) +
          `</div>`,
      )
      .join("");
    bodyHtml = `<div class="tp-body">${byRow}${aggRows}${droppedDetailsHtml(row.droppedFields, isZh)}</div>`;
  } else if (row.kind === "projection") {
    const colsHtml = row.outputs.length ? `<div class="tp-chip-wrap">${row.outputs.map((c) => chipHtml(c, isZh)).join("")}</div>` : "";
    bodyHtml = `<div class="tp-body">${colsHtml}${droppedDetailsHtml(row.droppedFields, isZh)}</div>`;
  }

  return (
    `<div class="tp-row" data-row="${row.id}" data-stages="${stagesAttr}">` +
    `<article class="tp-card${selCls}${errCls}" data-card="${row.id}" data-stages="${stagesAttr}" data-span-s="${row.origStart}" data-span-e="${row.origEnd}">` +
    `${topPort}${botPort}` +
    cardHeadHtml(row, isZh, headExtra) +
    bodyHtml +
    `</article></div>`
  );
}
