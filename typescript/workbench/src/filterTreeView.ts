// Role: Interactive Filter Sheet with default All-Stages Unified Overview plus per-stage De Morgan Keep/Drop tree and 3-valued truth simulator.
import type { FilterStageSummary, Locale, Position } from "@spl-validator/core";
import {
  buildDisplayFilterTree,
  buildUnifiedFilterOverview,
  collectLeafSourceIds,
  evaluateFilterTree,
  formatDisplayFormula,
  hasMixedPrecedence,
  isPassThroughFilter,
} from "./filterTreeLogic.js";
import type { DisplayFilterNode, TriBool } from "./filterTreeLogic.js";
import {
  bindInListWidgets,
  bindUnifiedOverviewEvents,
  renderInListExprHtml,
  renderUnifiedFilterOverviewHtml,
} from "./filterOverviewHtml.js";

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export interface FilterTreePanelOptions {
  locale: Locale;
  selectedStageIndex: number | null;
  onSelectStage: (stageIndex: number | null) => void;
  onSelectSpan?: (start: Position, end: Position, stageIndex: number) => void;
}

export function renderFilterTreePanel(
  container: HTMLElement,
  filterStages: readonly FilterStageSummary[] | undefined,
  options: FilterTreePanelOptions,
): void {
  const isZh = options.locale === "zh-CN";
  if (!filterStages?.length) {
    container.innerHTML = `<div class="wb-empty">${
      isZh
        ? "当前查询未包含 search / where / regex / dedup / head 过滤阶段。"
        : "No search / where / regex / dedup / head filter stages found in this query."
    }</div>`;
    return;
  }

  const activeStage =
    options.selectedStageIndex === null
      ? null
      : filterStages.find((f) => f.stageIndex === options.selectedStageIndex) ?? null;

  let polarity: "keep" | "drop" = container.dataset.ftPolarity === "drop" ? "drop" : "keep";
  const leafStates = new Map<string, TriBool>();

  const renderFunnelBar = (overviewMode: boolean): string => {
    const overviewBtn =
      `<button type="button" class="wb-chip ft-chip-all" data-filter-tab="all" aria-pressed="${overviewMode}">` +
      `${isZh ? "全部过滤 · 全景" : "All Filters · Overview"}</button>` +
      `<span class="ft-funnel-sep" aria-hidden="true"></span>`;

    const stagesHtml = filterStages
      .map((f, idx) => {
        const isAct = !overviewMode && activeStage?.stageIndex === f.stageIndex;
        const isPass = isPassThroughFilter(f.root);
        const lbl = `L${f.start.line} ${f.command} ${isPass ? (isZh ? "· 全放行" : "· pass") : `(${f.conditionCount})`}`;
        return (
          (idx > 0 ? `<span class="ft-funnel-arrow">→</span>` : "") +
          `<button type="button" class="wb-chip${isPass ? " ft-chip-pass" : ""}" data-filter-tab="${f.stageIndex}" aria-pressed="${isAct}">${escHtml(lbl)}</button>`
        );
      })
      .join("");

    return `<div class="ft-funnel-bar"><div class="wb-chip-row">${overviewBtn}${stagesHtml}</div></div>`;
  };

  const bindFunnelTabs = () => {
    container.querySelectorAll<HTMLButtonElement>("[data-filter-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const raw = btn.dataset.filterTab;
        options.onSelectStage(raw === "all" ? null : Number(raw));
      });
    });
  };

  // Mode A (Default): All-Stages Unified Overview — see Scope + Must Match + Exclusions in 1 screen!
  if (!activeStage) {
    const overview = buildUnifiedFilterOverview(filterStages, options.locale);
    container.innerHTML =
      `<div class="ft-wrap">` +
      `${renderFunnelBar(true)}` +
      `${renderUnifiedFilterOverviewHtml(overview, options.locale)}` +
      `</div>`;
    bindFunnelTabs();
    bindUnifiedOverviewEvents(container, isZh, options.onSelectStage, options.onSelectSpan);
    return;
  }

  // Mode B: Single-stage interactive tree with De Morgan Keep/Drop duality + 3-valued truth simulator
  const renderNode = (
    node: DisplayFilterNode,
    nodeValues: Map<string, TriBool>,
    depth = 0,
  ): string => {
    const val = nodeValues.get(node.id) ?? null;
    const isDropMode = polarity === "drop";
    const stateCls =
      val === true
        ? isDropMode ? " is-hit-drop" : " is-hit-keep"
        : val === false
          ? isDropMode ? " is-hit-keep" : " is-hit-drop"
          : "";
    const commentHtml = node.comment
      ? `<div class="ft-ov-comment"><span class="ft-ov-comment-mark">#</span>${escHtml(node.comment)}</div>`
      : "";

    if (node.kind === "leaf") {
      const hasInValues = Boolean(node.values?.length);
      const exprHtml = hasInValues
        ? renderInListExprHtml(node, isZh, Boolean(node.negated))
        : `<code class="ft-expr">${escHtml(node.exprText)}</code>`;

      const hint = isZh ? node.hintZh : node.hintEn;
      const tagsHtml = node.tags
        .map((t) => `<span class="ft-tag ft-tag--${t.kind}">${escHtml(isZh ? t.zh : t.en)}</span>`)
        .join("");
      const notBadge =
        node.negated && !isDropMode && !hasInValues
          ? `<span class="ft-tag ft-tag--not">${isZh ? "排除 NOT" : "NOT"}</span>`
          : "";

      const simControls = node.isPassThrough
        ? ""
        : `<div class="ft-sim-btns" role="group" aria-label="${isZh ? "模拟此条件真假" : "Simulate condition"}">` +
          `<button type="button" class="ft-sim-btn ft-sim-btn--t${val === true ? " is-on" : ""}" data-sim-id="${escHtml(node.sourceId)}" data-sim-neg="${node.negated ? "1" : "0"}" data-sim-val="true" title="${isZh ? "假设此条件成立" : "Assume true"}">✓</button>` +
          `<button type="button" class="ft-sim-btn ft-sim-btn--f${val === false ? " is-on" : ""}" data-sim-id="${escHtml(node.sourceId)}" data-sim-neg="${node.negated ? "1" : "0"}" data-sim-val="false" title="${isZh ? "假设此条件不成立" : "Assume false"}">✕</button>` +
          `</div>`;

      return (
        `${commentHtml}` +
        `<div class="ft-leaf-card${stateCls}" data-depth="${depth}" data-start="${node.startOffset}" data-end="${node.endOffset}" tabindex="0">` +
        `<div class="ft-leaf-main">` +
        `${notBadge}${exprHtml}` +
        (hint ? `<span class="ft-hint">${escHtml(hint)}</span>` : "") +
        `${tagsHtml}` +
        `</div>` +
        `${simControls}` +
        `</div>`
      );
    }

    if (node.kind === "not") {
      const inner = node.children?.[0];
      const innerKind = inner?.kind;
      const innerItems = inner?.children ?? (inner ? [inner] : []);
      const opTitle =
        innerKind === "xor"
          ? (isZh ? "排除 (NOT XOR) · 两项真假不同时剔除" : "NOT XOR · Exclude when the two conditions differ")
          : innerKind === "and"
          ? (isZh ? "排除 (NOT AND) · 以下全部成立则剔除" : "Exclude (NOT AND) · Drop when all match")
          : innerKind === "or"
            ? (isZh ? "排除 (NOT OR) · 命中以下任一项则剔除" : "Exclude (NOT OR) · Drop if any matches")
            : (isZh ? "排除 (NOT) · 命中即剔除" : "Exclude (NOT)");
      const valBadge =
        val === true
          ? `<span class="ft-eval-pill ft-eval-pill--keep">${isZh ? "未触发排除 · 放行 ✓" : "Not excluded · Pass ✓"}</span>`
          : val === false
            ? `<span class="ft-eval-pill ft-eval-pill--drop">${isZh ? "触发排除 · 丢弃 ✕" : "Excluded · Drop ✕"}</span>`
            : "";
      const childrenHtml = innerItems.map((ch) => renderNode(ch, nodeValues, depth + 1)).join("");
      return (
        `${commentHtml}` +
        `<div class="ft-group ft-group--not${stateCls}" data-depth="${depth}">` +
        `<div class="ft-group-head">` +
        `<span class="ft-gate-pill ft-gate-pill--not">${escHtml(opTitle)}</span>` +
        `<span class="ft-group-cnt">${innerItems.length} ${isZh ? "项" : "items"}</span>` +
        `${valBadge}` +
        `</div>` +
        `<div class="ft-group-body">${childrenHtml}</div>` +
        `</div>`
      );
    }

    const isAnd = node.kind === "and";
    const isRoot = depth === 0;
    const opTitle = node.kind === "xor"
      ? (isZh ? "XOR · 两项真假不同时成立" : "XOR · Exactly one condition matches")
      : isAnd
      ? isDropMode
        ? isRoot
          ? (isZh ? "AND · 以下全部成立才丢弃" : "AND · All must hold to drop")
          : (isZh ? "AND · 以下全部成立才触发" : "AND · All must hold")
        : (isZh ? "AND · 以下全部满足" : "AND · All must match")
      : isDropMode
        ? isRoot
          ? (isZh ? "OR · 命中以下任一项即丢弃" : "OR · Any match drops event")
          : (isZh ? "OR · 以下任一成立即触发" : "OR · Any match triggers")
        : (isZh ? "OR · 满足以下任一项" : "OR · Any match keeps event");

    const valBadge =
      val === true
        ? `<span class="ft-eval-pill ${isDropMode ? "ft-eval-pill--drop" : "ft-eval-pill--keep"}">${isZh ? "成立 ✓" : "True ✓"}</span>`
        : val === false
          ? `<span class="ft-eval-pill ${isDropMode ? "ft-eval-pill--keep" : "ft-eval-pill--drop"}">${isZh ? "不成立 ✕" : "False ✕"}</span>`
          : "";

    const childrenHtml = (node.children ?? []).map((ch) => renderNode(ch, nodeValues, depth + 1)).join("");
    return (
      `${commentHtml}` +
      `<div class="ft-group ft-group--${node.kind}${stateCls}" data-depth="${depth}">` +
      `<div class="ft-group-head">` +
      `<span class="ft-gate-pill ft-gate-pill--${node.kind}">${escHtml(opTitle)}</span>` +
      `<span class="ft-group-cnt">${(node.children ?? []).length} ${isZh ? "项" : "items"}</span>` +
      `${valBadge}` +
      `</div>` +
      `<div class="ft-group-body">${childrenHtml}</div>` +
      `</div>`
    );
  };

  const draw = () => {
    const displayTree = buildDisplayFilterTree(activeStage.root, activeStage.mode, polarity, options.locale);
    const { rootValue, nodeValues } = evaluateFilterTree(displayTree, leafStates, polarity);
    const formula = formatDisplayFormula(displayTree);
    const mixedPrec = hasMixedPrecedence(activeStage.root);
    const hasAnySim = [...leafStates.values()].some((v) => v !== null);
    const isDropMode = polarity === "drop";
    const passThrough = isPassThroughFilter(activeStage.root);

    const eventKept: TriBool = rootValue === null ? null : isDropMode ? !rootValue : rootValue;
    const simResultHtml = passThrough
      ? `<span class="ft-sim-verdict ft-sim-verdict--keep">${isZh ? "结果：全部保留（透传）" : "Pass-through"}</span>`
      : eventKept === true
        ? `<span class="ft-sim-verdict ft-sim-verdict--keep">${isZh ? "试算结果：事件保留 ✓" : "Result: KEPT ✓"}</span>`
        : eventKept === false
          ? `<span class="ft-sim-verdict ft-sim-verdict--drop">${isZh ? "试算结果：事件被过滤掉 ✕" : "Result: DROPPED ✕"}</span>`
          : `<span class="ft-sim-verdict">${isZh ? "点击右侧 ✓ / ✕ 可实时试算通过或拦截" : "Click ✓ / ✕ on leaves to test"}</span>`;

    const allLeafIds = collectLeafSourceIds(displayTree);
    const stageCommentHtml = activeStage.comment
      ? `<div class="ft-ov-comment"><span class="ft-ov-comment-mark">#</span>${escHtml(activeStage.comment)}</div>`
      : "";

    container.innerHTML =
      `<div class="ft-wrap">` +
      `${renderFunnelBar(false)}` +
      `<div class="ft-control-row">` +
      `<div class="wb-tabs" role="group" aria-label="${isZh ? "过滤逻辑视角" : "Filter polarity"}">` +
      `<button type="button" class="wb-tab" data-ft-pol="keep" aria-selected="${polarity === "keep"}">${isZh ? "放行条件（保留）" : "Keep Logic"}</button>` +
      `<button type="button" class="wb-tab" data-ft-pol="drop" aria-selected="${polarity === "drop"}">${isZh ? "拦截条件（德摩根反转）" : "Drop Logic (De Morgan)"}</button>` +
      `</div>` +
      `<div class="wb-controls">` +
      `${simResultHtml}` +
      (!passThrough && allLeafIds.length > 0
        ? `<button type="button" class="wb-btn wb-btn--ghost" data-sim-preset="all-true">${isZh ? "全✓" : "All ✓"}</button>` +
          `<button type="button" class="wb-btn wb-btn--ghost" data-sim-preset="all-false">${isZh ? "全✕" : "All ✕"}</button>` +
          (hasAnySim ? `<button type="button" class="wb-btn" data-sim-preset="reset">${isZh ? "重置" : "Reset"}</button>` : "")
        : "") +
      `</div>` +
      `</div>` +
      `<div class="ft-formula-card${isDropMode ? " ft-formula-card--drop" : ""}">` +
      `<div class="ft-formula-head">` +
      `<span class="ft-formula-label">${
        isDropMode
          ? (isZh ? "等效拦截公式（德摩根反转 · 满足即被丢弃）" : "Equivalent Drop Formula (De Morgan)")
          : (isZh ? "Splunk 实际生效括号结构（满足即保留）" : "Effective Splunk Parenthesized Formula")
      }</span>` +
      (mixedPrec
        ? `<span class="ft-tag ft-tag--warn">${escHtml(
            activeStage.mode === "search"
              ? (isZh ? "混合 AND/OR · search 中 OR 优先于 AND" : "Mixed AND/OR · search: OR > AND")
              : (isZh ? "混合 AND/OR · where 中 AND 优先于 OR" : "Mixed AND/OR · where: AND > OR"),
          )}</span>`
        : `<span class="wb-pos">${escHtml(isZh ? activeStage.precedenceNoteZh : activeStage.precedenceNoteEn)}</span>`) +
      `</div>` +
      `<code class="ft-formula-code">${escHtml(formula)}</code>` +
      `</div>` +
      `${stageCommentHtml}` +
      `<div class="ft-tree-canvas">${renderNode(displayTree, nodeValues, 0)}</div>` +
      `</div>`;

    bindFunnelTabs();
    bindInListWidgets(container, isZh);

    container.querySelectorAll<HTMLButtonElement>("[data-ft-pol]").forEach((btn) => {
      btn.addEventListener("click", () => {
        polarity = btn.dataset.ftPol as "keep" | "drop";
        container.dataset.ftPolarity = polarity;
        draw();
      });
    });

    container.querySelectorAll<HTMLButtonElement>("[data-sim-id]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const srcId = btn.dataset.simId!;
        const isNeg = btn.dataset.simNeg === "1";
        const desiredDisplayed = btn.dataset.simVal === "true";
        const desiredSource: boolean = isNeg ? !desiredDisplayed : desiredDisplayed;
        const cur = leafStates.get(srcId) ?? null;
        leafStates.set(srcId, cur === desiredSource ? null : desiredSource);
        draw();
      });
    });

    container.querySelectorAll<HTMLButtonElement>("[data-sim-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = btn.dataset.simPreset;
        if (p === "reset") {
          leafStates.clear();
        } else {
          const val = p === "all-true";
          for (const id of allLeafIds) leafStates.set(id, isDropMode ? !val : val);
        }
        draw();
      });
    });

    container.querySelectorAll<HTMLElement>(".ft-leaf-card").forEach((card) => {
      const jump = (e: Event) => {
        if ((e.target as HTMLElement)?.closest("[data-sim-id], [data-in-search], [data-in-toggle]")) return;
        const sOff = Number(card.dataset.start);
        const eOff = Number(card.dataset.end);
        if (options.onSelectSpan && sOff >= 0 && eOff >= sOff) {
          options.onSelectSpan(
            { line: activeStage.start.line, column: 1, offset: sOff },
            { line: activeStage.end.line, column: 1, offset: eOff },
            activeStage.stageIndex,
          );
        }
      };
      card.addEventListener("click", jump);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          jump(e);
        }
      });
    });
  };

  draw();
}
