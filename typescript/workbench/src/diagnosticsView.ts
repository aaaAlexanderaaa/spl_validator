// Role: Compact IDE-style single-row Problems & Optimization tray with click-to-jump, on-demand detail expansion, and inline AutoFix diff.
import { applyFixes, buildUnifiedDiff, groupDiagnosticsByRootCause } from "@spl-validator/core";
import type {
  DiagnosticCategory,
  DiagnosticGroup,
  Locale,
  OptimizationAdvice,
  Position,
  PresentedDiagnostic,
  ValidationResult,
} from "@spl-validator/core";

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export interface DiagnosticSelectTarget {
  start: Position;
  end: Position;
  stageIndex: number;
  title: string;
}

export interface DiagnosticsPanelOptions {
  locale: Locale;
  onApplyFix: (fixedSpl: string) => void;
  onSelectTarget?: (target: DiagnosticSelectTarget) => void;
}

type FilterKey = "all" | "error" | "field_macro" | "perf" | "semantic_limit";

const SHORT_CAT_ZH: Record<DiagnosticCategory, string> = {
  syntax: "语法",
  macro: "宏",
  field: "字段",
  semantic: "语义",
  limit: "限额",
  lookup: "表头",
  style: "写法",
};

const SHORT_CAT_EN: Record<DiagnosticCategory, string> = {
  syntax: "Syntax",
  macro: "Macro",
  field: "Field",
  semantic: "Sem",
  limit: "Limit",
  lookup: "Lkp",
  style: "Style",
};

export function renderDiagnosticsPanel(
  container: HTMLElement,
  spl: string,
  result: ValidationResult,
  options: DiagnosticsPanelOptions,
): void {
  const isZh = options.locale === "zh-CN";
  const groups = groupDiagnosticsByRootCause(result, options.locale);
  const opts = result.optimizations ?? [];
  const fixes = result.fixes ?? [];
  let activeFilter: FilterKey = "all";
  let showDiff = false;
  const expanded = new Set<string>();

  const shortCat = (cat: DiagnosticCategory) => (isZh ? SHORT_CAT_ZH[cat] : SHORT_CAT_EN[cat]);

  const impactTag = (imp: OptimizationAdvice["impact"]) =>
    isZh
      ? imp === "high" ? "高优" : imp === "medium" ? "优化" : "建议"
      : imp === "high" ? "High" : imp === "medium" ? "Perf" : "Tip";

  const renderGroupRow = (g: DiagnosticGroup, idx: number): string => {
    const r = g.root;
    const key = `g-${idx}`;
    const isOpen = expanded.has(key);
    const extraCnt = g.children.length
      ? `<span class="pr-more-pill">+${g.children.length}</span>`
      : "";
    const detailHtml = isOpen
      ? `<div class="pr-detail">` +
        (r.problem && r.problem !== r.title ? `<div class="pr-detail-line">${escHtml(r.problem)}</div>` : "") +
        (r.suggestion ? `<div class="pr-detail-sug"><strong>${isZh ? "处理：" : "Fix: "}</strong>${escHtml(r.suggestion)}</div>` : "") +
        (g.children.length
          ? `<div class="pr-children">` +
            g.children
              .map(
                (ch, ci) =>
                  `<button type="button" class="pr-child-chip" data-jump-group="${idx}" data-jump-child="${ci}">` +
                  `<span>${escHtml(ch.title)}</span><span class="wb-pos">L${ch.start.line}</span>` +
                  `</button>`,
              )
              .join("") +
            `</div>`
          : "") +
        `</div>`
      : "";

    return (
      `<div class="pr-item${isOpen ? " is-open" : ""}" data-sev="${r.severity}">` +
      `<div class="pr-row" data-jump-group="${idx}" data-toggle-key="${key}" role="button" tabindex="0" aria-expanded="${isOpen}">` +
      `<span class="pr-dot pr-dot--${r.severity}" aria-hidden="true"></span>` +
      `<span class="pr-tag" data-sev="${r.severity}">${escHtml(shortCat(r.category))}</span>` +
      `<span class="pr-title" title="${escHtml(r.title)}">${escHtml(r.title)}</span>` +
      `${extraCnt}` +
      `<span class="pr-loc">L${r.start.line}</span>` +
      `<span class="pr-chev" aria-hidden="true">${isOpen ? "▾" : "▸"}</span>` +
      `</div>` +
      `${detailHtml}` +
      `</div>`
    );
  };

  const renderOptRow = (o: OptimizationAdvice, idx: number): string => {
    const key = `o-${idx}`;
    const isOpen = expanded.has(key);
    const title = isZh ? o.titleZh : o.titleEn;
    const problem = isZh ? o.problemZh : o.problemEn;
    const sug = isZh ? o.suggestionZh : o.suggestionEn;
    const detailHtml = isOpen
      ? `<div class="pr-detail">` +
        (problem && problem !== title ? `<div class="pr-detail-line">${escHtml(problem)}</div>` : "") +
        `<div class="pr-detail-sug"><strong>${isZh ? "建议：" : "Action: "}</strong>${escHtml(sug)}</div>` +
        `</div>`
      : "";

    return (
      `<div class="pr-item pr-item--opt${isOpen ? " is-open" : ""}" data-impact="${o.impact}">` +
      `<div class="pr-row" data-jump-opt="${idx}" data-toggle-key="${key}" role="button" tabindex="0" aria-expanded="${isOpen}">` +
      `<span class="pr-dot pr-dot--opt" data-impact="${o.impact}" aria-hidden="true"></span>` +
      `<span class="pr-tag pr-tag--perf" data-impact="${o.impact}">${escHtml(impactTag(o.impact))}</span>` +
      `<span class="pr-title" title="${escHtml(title)}">${escHtml(title)}</span>` +
      `<span class="pr-loc">L${o.start.line}</span>` +
      `<span class="pr-chev" aria-hidden="true">${isOpen ? "▾" : "▸"}</span>` +
      `</div>` +
      `${detailHtml}` +
      `</div>`
    );
  };

  const draw = () => {
    const filteredGroups = groups.filter((g) => {
      if (activeFilter === "all") return true;
      if (activeFilter === "error") return g.root.severity === "error";
      if (activeFilter === "field_macro") return g.root.category === "field" || g.root.category === "macro" || g.root.category === "lookup";
      if (activeFilter === "semantic_limit") return g.root.category === "semantic" || g.root.category === "limit";
      return false;
    });
    const showOpts = activeFilter === "all" || activeFilter === "perf";

    const errCnt = groups.filter((g) => g.root.severity === "error").length;
    const fmCnt = groups.filter((g) => g.root.category === "field" || g.root.category === "macro" || g.root.category === "lookup").length;
    const slCnt = groups.filter((g) => g.root.category === "semantic" || g.root.category === "limit").length;

    const filterButtons: Array<{ key: FilterKey; label: string; count: number }> = [
      { key: "all", label: isZh ? "全部" : "All", count: groups.length + opts.length },
      ...(errCnt > 0 || activeFilter === "error" ? [{ key: "error" as const, label: isZh ? "错误" : "Errors", count: errCnt }] : []),
      ...(opts.length > 0 || activeFilter === "perf" ? [{ key: "perf" as const, label: isZh ? "优化" : "Perf", count: opts.length }] : []),
      ...(fmCnt > 0 || activeFilter === "field_macro" ? [{ key: "field_macro" as const, label: isZh ? "字段/宏" : "Fields", count: fmCnt }] : []),
      ...(slCnt > 0 || activeFilter === "semantic_limit" ? [{ key: "semantic_limit" as const, label: isZh ? "语义/限额" : "Semantics", count: slCnt }] : []),
    ];

    const fixBarHtml = fixes.length
      ? `<div class="wb-controls">` +
        `<button type="button" class="wb-btn wb-btn--ghost" data-action="toggle-diff" aria-pressed="${showDiff}">${isZh ? (showDiff ? "收起 Diff" : "Diff") : showDiff ? "Hide Diff" : "Diff"}</button>` +
        `<button type="button" class="wb-btn wb-btn--primary" data-action="apply-fix">${isZh ? `一键修复 (${fixes.length})` : `AutoFix (${fixes.length})`}</button>` +
        `</div>`
      : "";

    const diffHtml = (() => {
      if (!fixes.length || !showDiff) return "";
      const outcome = applyFixes(spl, fixes);
      const diff = buildUnifiedDiff(spl, outcome.fixedSpl);
      return (
        `<div class="wb-diff" style="margin:6px 10px 0">` +
        diff
          .map((line) => {
            const pfx = line.kind === "add" ? "+ " : line.kind === "remove" ? "- " : "  ";
            return `<div class="wb-diff-line" data-kind="${line.kind}">${escHtml(pfx + line.text)}</div>`;
          })
          .join("") +
        `</div>`
      );
    })();

    const listRows =
      (filteredGroups.length ? filteredGroups.map((g) => renderGroupRow(g, groups.indexOf(g))).join("") : "") +
      (showOpts && opts.length ? opts.map((o, i) => renderOptRow(o, i)).join("") : "");

    container.innerHTML =
      `<div class="wb-diag-bar">` +
      `<div class="wb-chip-row">` +
      filterButtons
        .map(
          (b) =>
            `<button type="button" class="wb-chip" data-diag-filter="${b.key}" aria-pressed="${activeFilter === b.key}">${escHtml(b.label)} ${b.count}</button>`,
        )
        .join("") +
      `</div>` +
      `${fixBarHtml}` +
      `</div>` +
      `${diffHtml}` +
      `<div class="pr-list">` +
      (listRows || `<div class="wb-empty" style="padding:12px">${isZh ? "无问题或优化提醒" : "No issues in this filter"}</div>`) +
      `</div>`;

    container.querySelectorAll<HTMLButtonElement>("[data-diag-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeFilter = btn.dataset.diagFilter as FilterKey;
        draw();
      });
    });

    const fireTarget = (d: PresentedDiagnostic) => {
      options.onSelectTarget?.({ start: d.start, end: d.end, stageIndex: d.stageIndex, title: d.title });
    };

    const toggleRow = (key: string) => {
      if (expanded.has(key)) expanded.delete(key);
      else expanded.add(key);
      draw();
    };

    container.querySelectorAll<HTMLElement>(".pr-row[data-jump-group]").forEach((el) => {
      const handle = () => {
        const grp = groups[Number(el.dataset.jumpGroup)];
        if (grp) fireTarget(grp.root);
        if (el.dataset.toggleKey) toggleRow(el.dataset.toggleKey);
      };
      el.addEventListener("click", handle);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handle(); }
      });
    });

    container.querySelectorAll<HTMLElement>(".pr-child-chip[data-jump-child]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const grp = groups[Number(el.dataset.jumpGroup)];
        const ch = grp?.children[Number(el.dataset.jumpChild)];
        if (ch) fireTarget(ch);
      });
    });

    container.querySelectorAll<HTMLElement>(".pr-row[data-jump-opt]").forEach((el) => {
      const handle = () => {
        const o = opts[Number(el.dataset.jumpOpt)];
        if (o) {
          options.onSelectTarget?.({
            start: o.start,
            end: o.end,
            stageIndex: o.stageIndex,
            title: isZh ? o.titleZh : o.titleEn,
          });
        }
        if (el.dataset.toggleKey) toggleRow(el.dataset.toggleKey);
      };
      el.addEventListener("click", handle);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handle(); }
      });
    });

    container.querySelector('[data-action="toggle-diff"]')?.addEventListener("click", () => {
      showDiff = !showDiff;
      draw();
    });

    container.querySelector('[data-action="apply-fix"]')?.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const outcome = applyFixes(spl, fixes);
      options.onApplyFix(outcome.fixedSpl);
    });
  };

  draw();
}
