// Role: Render the unified all-stage Filter Overview (Scope / Must Match / Exclusions / Pruners) and searchable collapsible IN-list cards.
import type { Locale, Position } from "@spl-validator/core";
import type { DisplayFilterNode, UnifiedFilterOverview, UnifiedOverviewItem } from "./filterTreeLogic.js";

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const IN_COLLAPSE_LIMIT = 8;

/**
 * Render an `IN` / `NOT IN` leaf cleanly:
 * - <= 8 values: inline badge pills.
 * - > 8 values: collapsible searchable pill set with live filter input & expand toggle.
 */
export function renderInListExprHtml(
  node: DisplayFilterNode,
  isZh: boolean,
  isNegated: boolean,
): string {
  const vals = node.values ?? [];
  const field = node.field ?? "";
  const op = isNegated ? "NOT IN" : "IN";
  const opCls = isNegated ? "ft-op ft-op--not" : "ft-op";

  if (vals.length <= IN_COLLAPSE_LIMIT) {
    return (
      `<span class="ft-field">${escHtml(field)}</span>` +
      `<span class="${opCls}">${op}</span>` +
      `<span class="ft-in-list">${vals.map((v) => `<span class="ft-in-val">${escHtml(v)}</span>`).join("")}</span>`
    );
  }

  const pillsHtml = vals
    .map(
      (v, idx) =>
        `<span class="ft-in-val${idx >= IN_COLLAPSE_LIMIT ? " is-extra" : ""}" data-in-item="${escHtml(v.toLowerCase())}">${escHtml(v)}</span>`,
    )
    .join("");
  const hiddenCount = vals.length - IN_COLLAPSE_LIMIT;

  return (
    `<div class="ft-in-box" data-in-box="1" data-expanded="0">` +
    `<div class="ft-in-box-head">` +
    `<span class="ft-field">${escHtml(field)}</span>` +
    `<span class="${opCls}">${op} · ${vals.length} ${isZh ? "项" : "items"}</span>` +
    `<input type="search" class="ft-in-search" data-in-search="1" placeholder="${isZh ? `筛选 ${vals.length} 项…` : `Filter ${vals.length} items…`}" aria-label="${isZh ? "筛选集合项" : "Filter set items"}" />` +
    `<button type="button" class="wb-btn wb-btn--ghost ft-in-toggle" data-in-toggle="1" data-more="${hiddenCount}">${isZh ? `展开全部 (+${hiddenCount})` : `Show all (+${hiddenCount})`}</button>` +
    `</div>` +
    `<div class="ft-in-list" data-in-list="1">${pillsHtml}</div>` +
    `<div class="ft-in-empty" data-in-empty="1" hidden>${isZh ? "没有匹配的条目" : "No matching items"}</div>` +
    `</div>`
  );
}

/**
 * Bind interactive search & expand/collapse listeners on all `.ft-in-box` widgets inside `root`.
 */
export function bindInListWidgets(root: HTMLElement, isZh: boolean): void {
  root.querySelectorAll<HTMLElement>('[data-in-box="1"]').forEach((box) => {
    const input = box.querySelector<HTMLInputElement>('[data-in-search="1"]');
    const toggle = box.querySelector<HTMLButtonElement>('[data-in-toggle="1"]');
    const items = [...box.querySelectorAll<HTMLElement>("[data-in-item]")];
    const emptyEl = box.querySelector<HTMLElement>('[data-in-empty="1"]');
    const more = Number(toggle?.dataset.more ?? "0");

    const sync = () => {
      const q = (input?.value ?? "").trim().toLowerCase();
      const expanded = box.dataset.expanded === "1";
      let visible = 0;
      for (const el of items) {
        const text = el.dataset.inItem ?? "";
        const extra = el.classList.contains("is-extra");
        const match = q ? text.includes(q) : expanded || !extra;
        el.hidden = !match;
        if (match) visible += 1;
      }
      if (emptyEl) emptyEl.hidden = visible > 0;
      if (toggle) {
        toggle.hidden = q.length > 0;
        toggle.textContent = expanded
          ? (isZh ? "收起列表" : "Collapse")
          : (isZh ? `展开全部 (+${more})` : `Show all (+${more})`);
      }
    };

    input?.addEventListener("click", (e) => e.stopPropagation());
    input?.addEventListener("input", sync);
    toggle?.addEventListener("click", (e) => {
      e.stopPropagation();
      box.dataset.expanded = box.dataset.expanded === "1" ? "0" : "1";
      sync();
    });
    sync();
  });
}

function renderInlineClause(node: DisplayFilterNode, isZh: boolean, insideExclude = false): string {
  if (node.kind === "leaf") {
    const hasIn = Boolean(node.values?.length);
    const exprHtml = hasIn
      ? renderInListExprHtml(node, isZh, insideExclude ? false : Boolean(node.negated))
      : `<code class="ft-expr">${escHtml(node.exprText)}</code>`;
    const tagsHtml = node.tags
      .map((t) => `<span class="ft-tag ft-tag--${t.kind}">${escHtml(isZh ? t.zh : t.en)}</span>`)
      .join("");
    return `<div class="ft-ov-leaf">${exprHtml}${tagsHtml}</div>`;
  }

  if (node.kind === "not" && node.children?.[0]) {
    return renderInlineClause(node.children[0], isZh, true);
  }

  if (node.kind === "and" || node.kind === "or" || node.kind === "xor") {
    const isAnd = node.kind === "and";
    const children = node.children ?? [];
    const label = node.kind === "xor"
      ? (insideExclude ? (isZh ? "剔除 (NOT XOR)" : "Exclude (NOT XOR)") : (isZh ? "恰有一项成立 (XOR)" : "Exactly one matches (XOR)"))
      : insideExclude
      ? isAnd
        ? (isZh ? `同时满足以下 ${children.length} 项则剔除` : `Exclude when ALL ${children.length} match`)
        : (isZh ? `命中以下任一项则剔除 (${children.length})` : `Exclude if ANY of ${children.length} matches`)
      : isAnd
        ? (isZh ? `同时满足以下 ${children.length} 项 (AND)` : `All ${children.length} must match (AND)`)
        : (isZh ? `满足以下任一项 (OR · ${children.length})` : `Any of ${children.length} matches (OR)`);
    const pillCls = insideExclude ? "ft-gate-pill ft-gate-pill--not" : `ft-gate-pill ft-gate-pill--${node.kind}`;
    const joiner = `<span class="ft-ov-joiner">${node.kind.toUpperCase()}</span>`;
    const innerHtml = children
      .map((ch) => `<div class="ft-ov-subitem" data-start="${ch.startOffset}" data-end="${ch.endOffset}">${renderInlineClause(ch, isZh, false)}</div>`)
      .join(joiner);
    return (
      `<div class="ft-ov-compound">` +
      `<div class="ft-ov-compound-head"><span class="${pillCls}">${escHtml(label)}</span></div>` +
      `<div class="ft-ov-compound-body">${innerHtml}</div>` +
      `</div>`
    );
  }

  return `<code class="ft-expr">${escHtml(node.exprText)}</code>`;
}

function renderOverviewRow(item: UnifiedOverviewItem, index: number, isZh: boolean, kind: "match" | "exclude" | "prune"): string {
  const commentHtml = item.comment
    ? `<div class="ft-ov-comment"><span class="ft-ov-comment-mark">#</span>${escHtml(item.comment)}</div>`
    : "";
  const stageLabel = `L${item.line} ${item.command}`;
  const isCompoundExclude = kind === "exclude" && item.node.kind === "not";
  const bodyHtml = isCompoundExclude
    ? renderInlineClause(item.node, isZh, true)
    : kind === "exclude" && item.node.kind === "leaf" && item.node.values?.length
      ? `<div class="ft-ov-leaf">${renderInListExprHtml(item.node, isZh, true)}</div>`
      : renderInlineClause(item.node, isZh, false);

  const hint = isZh ? item.node.hintZh : item.node.hintEn;
  const showHint = hint && !isCompoundExclude && kind === "match";

  return (
    `${commentHtml}` +
    `<div class="ft-ov-row ft-ov-row--${kind}" data-ov-start="${item.node.startOffset}" data-ov-end="${item.node.endOffset}" data-ov-stage="${item.stageIndex}" data-ov-line="${item.line}" tabindex="0">` +
    `<span class="ft-ov-num">${index + 1}</span>` +
    `<div class="ft-ov-content">` +
    `${bodyHtml}` +
    (showHint ? `<span class="ft-hint">${escHtml(hint!)}</span>` : "") +
    `</div>` +
    `<button type="button" class="ft-ov-stage-btn" data-jump-stage="${item.stageIndex}" title="${isZh ? "切换到该阶段进行 ✓/✕ 试算" : "Simulate this stage"}">${escHtml(stageLabel)}</button>` +
    `</div>`
  );
}

export function renderUnifiedFilterOverviewHtml(
  overview: UnifiedFilterOverview,
  locale: Locale,
): string {
  const isZh = locale === "zh-CN";
  const scopeCount = overview.scope.length;
  const matchCount = overview.matches.length;
  const excludeCount = overview.exclusions.length;
  const prunerCount = overview.pruners.length;

  const summaryHtml =
    `<div class="ft-ov-banner">` +
    `<div class="ft-ov-stats">` +
    `<span class="ft-ov-stat ft-ov-stat--scope">${isZh ? `数据范围 ${scopeCount}` : `Scope ${scopeCount}`}</span>` +
    `<span class="ft-ov-stat ft-ov-stat--match">${isZh ? `必须命中 ${matchCount}` : `Match ${matchCount}`}</span>` +
    `<span class="ft-ov-stat ft-ov-stat--exclude">${isZh ? `排除规则 ${excludeCount}` : `Exclude ${excludeCount}`}</span>` +
    (prunerCount ? `<span class="ft-ov-stat">${isZh ? `去重/截断 ${prunerCount}` : `Prune ${prunerCount}`}</span>` : "") +
    `</div>` +
    `<span class="ft-hint">${isZh ? "跨全部过滤阶段汇总 · 点击条件定位源码，点右侧阶段标签可进入 ✓/✕ 试算" : "All filter stages combined · click any clause to jump to SPL"}</span>` +
    `</div>`;

  if (scopeCount === 0 && matchCount === 0 && excludeCount === 0 && prunerCount === 0) {
    return `${summaryHtml}<div class="wb-empty">${isZh ? "所有过滤阶段均为全放行（*），未剔除任何事件。" : "All filter stages are pass-through (*)."}</div>`;
  }

  const scopeHtml = scopeCount
    ? `<section class="ft-ov-sec ft-ov-sec--scope">` +
      `<div class="ft-ov-sec-head"><span class="ft-ov-badge ft-ov-badge--scope">${isZh ? "① 数据范围" : "1. Data Scope"}</span><span class="ft-hint">${isZh ? "限定扫描的索引与日志来源" : "Index and source scope"}</span></div>` +
      `<div class="ft-ov-scope-pills">` +
      overview.scope
        .map(
          (item) =>
            `<button type="button" class="ft-scope-chip" data-ov-start="${item.node.startOffset}" data-ov-end="${item.node.endOffset}" data-ov-stage="${item.stageIndex}" data-ov-line="${item.line}">${escHtml(item.node.exprText)}</button>`,
        )
        .join("") +
      `</div></section>`
    : "";

  const matchHtml = matchCount
    ? `<section class="ft-ov-sec ft-ov-sec--match">` +
      `<div class="ft-ov-sec-head"><span class="ft-ov-badge ft-ov-badge--match">${isZh ? `② 必须同时满足（${matchCount} 项）` : `2. Must Match (${matchCount})`}</span><span class="ft-hint">${isZh ? "事件必须全部命中以下条件才会保留" : "Events must match all clauses below"}</span></div>` +
      `<div class="ft-ov-list">${overview.matches.map((it, i) => renderOverviewRow(it, i, isZh, "match")).join("")}</div>` +
      `</section>`
    : "";

  const excludeHtml = excludeCount
    ? `<section class="ft-ov-sec ft-ov-sec--exclude">` +
      `<div class="ft-ov-sec-head"><span class="ft-ov-badge ft-ov-badge--exclude">${isZh ? `③ 排除规则（${excludeCount} 条）` : `3. Exclusions (${excludeCount})`}</span><span class="ft-hint">${isZh ? "跨 search / where 汇总 · 命中以下任意 1 条即剔除" : "Combined across stages · matching any rule drops event"}</span></div>` +
      `<div class="ft-ov-list">${overview.exclusions.map((it, i) => renderOverviewRow(it, i, isZh, "exclude")).join("")}</div>` +
      `</section>`
    : "";

  const prunerHtml = prunerCount
    ? `<section class="ft-ov-sec">` +
      `<div class="ft-ov-sec-head"><span class="ft-ov-badge">${isZh ? `④ 去重与截断（${prunerCount} 项）` : `4. Row Pruning (${prunerCount})`}</span></div>` +
      `<div class="ft-ov-list">${overview.pruners.map((it, i) => renderOverviewRow(it, i, isZh, "prune")).join("")}</div>` +
      `</section>`
    : "";

  return `${summaryHtml}${scopeHtml}${matchHtml}${excludeHtml}${prunerHtml}`;
}

export function bindUnifiedOverviewEvents(
  container: HTMLElement,
  isZh: boolean,
  onSelectStage: (stageIndex: number | null) => void,
  onSelectSpan?: (start: Position, end: Position, stageIndex: number) => void,
): void {
  bindInListWidgets(container, isZh);

  container.querySelectorAll<HTMLButtonElement>("[data-jump-stage]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      onSelectStage(Number(btn.dataset.jumpStage));
    });
  });

  container.querySelectorAll<HTMLElement>("[data-ov-start]").forEach((el) => {
    const jump = (e: Event) => {
      if ((e.target as HTMLElement)?.closest("[data-jump-stage], [data-in-search], [data-in-toggle]")) return;
      const sOff = Number(el.dataset.ovStart);
      const eOff = Number(el.dataset.ovEnd);
      const stg = Number(el.dataset.ovStage);
      const line = Number(el.dataset.ovLine || "1");
      if (onSelectSpan && sOff >= 0 && eOff >= sOff) {
        onSelectSpan({ line, column: 1, offset: sOff }, { line, column: 1, offset: eOff }, stg);
      }
    };
    el.addEventListener("click", jump);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        jump(e);
      }
    });
  });
}
