// Role: Code-free root-cause diagnostics navigator, deep performance optimization advisor, 3-way click sync, and AutoFix diff view.
import { applyFixes, buildUnifiedDiff, groupDiagnosticsByRootCause } from "@spl-validator/core";
import type {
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

  const impactLabel = (imp: OptimizationAdvice["impact"]) =>
    isZh
      ? imp === "high"
        ? "高收益优化"
        : imp === "medium"
          ? "中收益优化"
          : "可读性建议"
      : imp === "high"
        ? "High Impact"
        : imp === "medium"
          ? "Medium Impact"
          : "Low Impact";

  const renderGroupCard = (g: DiagnosticGroup, idx: number): string => {
    const r = g.root;
    const posText = isZh
      ? `第 ${r.start.line} 行 · 列 ${r.start.column}${r.stageIndex >= 0 ? ` · 第 ${r.stageIndex + 1} 步` : ""}`
      : `Ln ${r.start.line}, Col ${r.start.column}${r.stageIndex >= 0 ? ` · Stage ${r.stageIndex + 1}` : ""}`;

    const childrenHtml = g.children.length
      ? `<details class="wb-cascade">` +
        `<summary>${escHtml(g.rootCauseReason ?? (isZh ? `展开 ${g.children.length} 条相关提示` : `Show ${g.children.length} related items`))}</summary>` +
        `<div class="wb-cascade-list">` +
        g.children
          .map(
            (ch, ci) =>
              `<div class="wb-cascade-item" data-jump-group="${idx}" data-jump-child="${ci}" tabindex="0">` +
              `<span class="wb-cat-pill">${escHtml(ch.categoryLabel)}</span>` +
              `<span>${escHtml(ch.title)}</span>` +
              `<span class="wb-pos">${isZh ? `第 ${ch.start.line} 行` : `Ln ${ch.start.line}`}</span>` +
              `</div>`,
          )
          .join("") +
        `</div></details>`
      : "";

    return (
      `<article class="wb-issue wb-issue--clickable" data-sev="${r.severity}" data-jump-group="${idx}" tabindex="0">` +
      `<div class="wb-issue-head">` +
      `<span class="wb-cat-pill" data-sev="${r.severity}">${escHtml(r.categoryLabel)}</span>` +
      `<span class="wb-issue-title">${escHtml(r.title)}</span>` +
      `<span class="wb-pos">${escHtml(posText)}</span>` +
      `</div>` +
      `<div class="wb-issue-body">${escHtml(r.problem)}</div>` +
      (r.suggestion
        ? `<div class="wb-sug"><strong>${isZh ? "建议：" : "Suggestion: "}</strong>${escHtml(r.suggestion)}</div>`
        : "") +
      childrenHtml +
      `</article>`
    );
  };

  const renderOptCard = (o: OptimizationAdvice, idx: number): string => {
    const posText = isZh
      ? `第 ${o.start.line} 行 · 第 ${o.stageIndex + 1} 步`
      : `Ln ${o.start.line} · Stage ${o.stageIndex + 1}`;
    return (
      `<article class="wb-issue wb-issue--clickable wb-issue--opt" data-impact="${o.impact}" data-jump-opt="${idx}" tabindex="0">` +
      `<div class="wb-issue-head">` +
      `<span class="wb-cat-pill wb-cat-pill--perf" data-impact="${o.impact}">${escHtml(impactLabel(o.impact))}</span>` +
      `<span class="wb-issue-title">${escHtml(isZh ? o.titleZh : o.titleEn)}</span>` +
      `<span class="wb-pos">${escHtml(posText)}</span>` +
      `</div>` +
      `<div class="wb-issue-body">${escHtml(isZh ? o.problemZh : o.problemEn)}</div>` +
      `<div class="wb-sug"><strong>${isZh ? "优化做法：" : "Action: "}</strong>${escHtml(isZh ? o.suggestionZh : o.suggestionEn)}</div>` +
      `</article>`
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

    const filterButtons: Array<{ key: FilterKey; label: string; count: number }> = [
      { key: "all", label: isZh ? "全部" : "All", count: groups.length + opts.length },
      { key: "error", label: isZh ? "语法错误" : "Errors", count: groups.filter((g) => g.root.severity === "error").length },
      { key: "perf", label: isZh ? "性能优化" : "Performance", count: opts.length },
      {
        key: "field_macro",
        label: isZh ? "字段与宏" : "Fields & Macros",
        count: groups.filter((g) => g.root.category === "field" || g.root.category === "macro" || g.root.category === "lookup").length,
      },
      {
        key: "semantic_limit",
        label: isZh ? "语义与限额" : "Semantics & Limits",
        count: groups.filter((g) => g.root.category === "semantic" || g.root.category === "limit").length,
      },
    ];

    const fixHtml = (() => {
      if (!fixes.length) return "";
      const outcome = applyFixes(spl, fixes);
      const diff = buildUnifiedDiff(spl, outcome.fixedSpl);
      return (
        `<details class="wb-fix-box">` +
        `<summary class="wb-editor-bar" style="cursor:pointer;margin-bottom:0">` +
        `<span class="wb-label" style="color:var(--spl-accent)">${isZh ? `▸ 一键自动修复（${fixes.length} 处可执行改写 · 点击查看 Diff）` : `▸ AutoFix (${fixes.length} safe edits · click for diff)`}</span>` +
        `<button type="button" class="wb-btn wb-btn--primary" data-action="apply-fix">${isZh ? "应用修复" : "Apply AutoFix"}</button>` +
        `</summary>` +
        `<div class="wb-diff" style="margin-top:8px">` +
        diff
          .map((line) => {
            const pfx = line.kind === "add" ? "+ " : line.kind === "remove" ? "- " : "  ";
            return `<div class="wb-diff-line" data-kind="${line.kind}">${escHtml(pfx + line.text)}</div>`;
          })
          .join("") +
        `</div>` +
        `</details>`
      );
    })();

    container.innerHTML =
      `<div class="wb-diag-bar">` +
      `<div class="wb-chip-row">` +
      filterButtons
        .map(
          (b) =>
            `<button type="button" class="wb-chip" data-diag-filter="${b.key}" aria-pressed="${activeFilter === b.key}">${escHtml(b.label)} (${b.count})</button>`,
        )
        .join("") +
      `</div>` +
      `<span class="wb-pos">${isZh ? "点击任意条目即可定位源码与拓扑节点" : "Click to jump to line & topology node"}</span>` +
      `</div>` +
      `<div style="padding:10px 12px;display:flex;flex-direction:column;gap:9px">` +
      fixHtml +
      `<div class="wb-issue-list">` +
      (filteredGroups.length
        ? filteredGroups.map((g) => renderGroupCard(g, groups.indexOf(g))).join("")
        : "") +
      (showOpts && opts.length ? opts.map((o, i) => renderOptCard(o, i)).join("") : "") +
      (!filteredGroups.length && !(showOpts && opts.length)
        ? `<div class="wb-empty">${isZh ? "当前筛选下无问题或优化建议。" : "No diagnostics or optimization notices in this filter."}</div>`
        : "") +
      `</div>` +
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

    container.querySelectorAll<HTMLElement>("[data-jump-group]").forEach((el) => {
      const handler = (e: Event) => {
        if ((e.target as Element)?.closest("summary")) return;
        const gIdx = Number(el.dataset.jumpGroup);
        const cIdxAttr = el.dataset.jumpChild;
        const grp = groups[gIdx];
        if (!grp) return;
        e.stopPropagation();
        if (cIdxAttr !== undefined) {
          const ch = grp.children[Number(cIdxAttr)];
          if (ch) fireTarget(ch);
        } else {
          fireTarget(grp.root);
        }
      };
      el.addEventListener("click", handler);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handler(e);
        }
      });
    });

    container.querySelectorAll<HTMLElement>("[data-jump-opt]").forEach((el) => {
      const handler = () => {
        const o = opts[Number(el.dataset.jumpOpt)];
        if (!o) return;
        options.onSelectTarget?.({
          start: o.start,
          end: o.end,
          stageIndex: o.stageIndex,
          title: isZh ? o.titleZh : o.titleEn,
        });
      };
      el.addEventListener("click", handler);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handler();
        }
      });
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
