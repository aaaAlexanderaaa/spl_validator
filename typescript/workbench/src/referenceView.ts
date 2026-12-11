// Role: Interactive Splunk 10.0 Reference & CheatSheet Hub with 10 curated demos, 3-stage element map, instant search, and live query highlight.
import type { Locale } from "@spl-validator/core";
import { REFERENCE_DATA } from "./generated/referenceData.js";
import type { ReferenceCommandEntry, ReferenceDemoCase, ReferenceFunctionEntry } from "./generated/referenceData.js";

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export interface ReferencePanelOptions {
  locale: Locale;
  activeCommands: ReadonlySet<string>;
  initialSubTab?: "demos" | "commands" | "functions" | "grammar";
  onLoadDemo: (demo: ReferenceDemoCase) => void;
}

export function renderReferencePanel(container: HTMLElement, options: ReferencePanelOptions): void {
  const isZh = options.locale === "zh-CN";
  let subTab: "demos" | "commands" | "functions" | "grammar" = options.initialSubTab ?? "commands";
  let searchTerm = "";
  let selectedCmd: ReferenceCommandEntry | null = REFERENCE_DATA.commands.find((c) => c.name === "stats") ?? null;
  let selectedFn: ReferenceFunctionEntry | null = null;

  const draw = () => {
    const q = searchTerm.trim().toLowerCase();

    const subTabBar =
      `<div class="ctx-top-bar">` +
      `<div class="wb-tabs" role="tablist">` +
      `<button type="button" class="wb-tab" data-ref-sub="demos" aria-selected="${subTab === "demos"}">${isZh ? `实战案例库 (${REFERENCE_DATA.demos.length})` : `Real-World Demos (${REFERENCE_DATA.demos.length})`}</button>` +
      `<button type="button" class="wb-tab" data-ref-sub="commands" aria-selected="${subTab === "commands"}">${isZh ? `三阶段命令图谱 (${REFERENCE_DATA.commandCount})` : `Command Map (${REFERENCE_DATA.commandCount})`}</button>` +
      `<button type="button" class="wb-tab" data-ref-sub="functions" aria-selected="${subTab === "functions"}">${isZh ? `eval/stats 函数 (${REFERENCE_DATA.functionCount})` : `Functions (${REFERENCE_DATA.functionCount})`}</button>` +
      `<button type="button" class="wb-tab" data-ref-sub="grammar" aria-selected="${subTab === "grammar"}">${isZh ? "核心语法与陷阱" : "Grammar Rules"}</button>` +
      `</div>` +
      `<div class="wb-controls">` +
      `<input type="search" class="wb-input" data-role="ref-search" value="${escHtml(searchTerm)}" placeholder="${isZh ? "检索命令、函数、别名或中文用途…" : "Filter commands, aliases, functions…"}" />` +
      `<span class="wb-pos">Splunk ${escHtml(REFERENCE_DATA.splunkVersion)}</span>` +
      `</div>` +
      `</div>`;

    let bodyHtml = "";

    if (subTab === "demos") {
      const demos = REFERENCE_DATA.demos.filter(
        (d) =>
          !q ||
          d.titleZh.toLowerCase().includes(q) ||
          d.titleEn.toLowerCase().includes(q) ||
          d.category.toLowerCase().includes(q) ||
          d.spl.toLowerCase().includes(q),
      );
      bodyHtml =
        `<div class="ref-grid">` +
        demos
          .map(
            (d) =>
              `<article class="ref-demo-card">` +
              `<div class="ctx-query-head">` +
              `<span class="wb-cat-pill wb-cat-pill--perf">${escHtml(d.category)}</span>` +
              `<button type="button" class="wb-btn wb-btn--primary" data-load-demo="${escHtml(d.id)}">${isZh ? "一键载入分析" : "Load in Workbench"}</button>` +
              `</div>` +
              `<strong style="font-size:13px">${escHtml(isZh ? d.titleZh : d.titleEn)}</strong>` +
              `<div class="ctx-query-desc">${escHtml(isZh ? d.summaryZh : d.summaryEn)}</div>` +
              `<pre class="ctx-query-pre">${escHtml(d.spl.split("\n").slice(0, 5).join("\n") + (d.spl.split("\n").length > 5 ? "\n…" : ""))}</pre>` +
              `<div class="wb-pos">${
                d.macrosConf ? (isZh ? "含内置 macros.conf" : "Includes macros.conf") : ""
              }${d.macrosConf && d.indexCatalog.length ? " · " : ""}${
                d.indexCatalog.length ? (isZh ? `含 ${d.indexCatalog[0]!.fields.length} 个索引字段` : `${d.indexCatalog[0]!.fields.length} index fields`) : ""
              }</div>` +
              `</article>`,
          )
          .join("") +
        `</div>`;
    } else if (subTab === "commands") {
      const matched = REFERENCE_DATA.commands.filter(
        (c) =>
          !q ||
          c.name.includes(q) ||
          c.summaryZh.toLowerCase().includes(q) ||
          c.shortdesc.toLowerCase().includes(q) ||
          c.aliases.some((a) => a.includes(q)),
      );
      const buckets: Array<{ key: string; titleZh: string; titleEn: string; items: ReferenceCommandEntry[] }> = [
        {
          key: "generating",
          titleZh: "第一阶段 · 生成类命令（Generating — 位于管道首位）",
          titleEn: "Stage 1 · Generating Commands",
          items: matched.filter((c) => c.type === "generating"),
        },
        {
          key: "streaming",
          titleZh: "第二阶段 · 流式与过滤处理（Streaming — 逐事件计算/过滤/提取）",
          titleEn: "Stage 2 · Streaming & Filtering Commands",
          items: matched.filter((c) => c.type !== "generating" && c.type !== "transforming"),
        },
        {
          key: "transforming",
          titleZh: "第三阶段 · 转换与聚合（Transforming — 重塑表结构）",
          titleEn: "Stage 3 · Transforming & Aggregating Commands",
          items: matched.filter((c) => c.type === "transforming"),
        },
      ];

      const detailHtml = selectedCmd
        ? `<div class="ref-detail-card">` +
          `<div class="ctx-query-head">` +
          `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">` +
          `<strong style="font-family:var(--spl-font-mono);font-size:15px">${escHtml(selectedCmd.name)}</strong>` +
          `<span class="wb-cat-pill">${escHtml(selectedCmd.type)}</span>` +
          (selectedCmd.filtersEvents ? `<span class="wb-cat-pill" data-sev="warning">${isZh ? "会过滤事件" : "Filters rows"}</span>` : "") +
          (selectedCmd.aliases.length ? `<span class="wb-pos">${isZh ? "别名：" : "Aliases: "}${escHtml(selectedCmd.aliases.join(", "))}</span>` : "") +
          `</div>` +
          `<a href="${escHtml(selectedCmd.docUrl)}" target="_blank" rel="noopener noreferrer">${isZh ? "Splunk 10.0 官方文档 ↗" : "Splunk 10.0 Docs ↗"}</a>` +
          `</div>` +
          (selectedCmd.summaryZh ? `<div><strong>${isZh ? "中文速览：" : "Summary: "}</strong>${escHtml(selectedCmd.summaryZh)}</div>` : "") +
          (selectedCmd.shortdesc ? `<div class="ctx-query-desc">${escHtml(selectedCmd.shortdesc)}</div>` : "") +
          `<pre class="ctx-query-pre">${escHtml(selectedCmd.syntax)}</pre>` +
          (selectedCmd.example
            ? `<div><span class="wb-label">${isZh ? "官方示例" : "Official Example"}</span><pre class="ctx-query-pre" style="margin-top:4px">${escHtml(selectedCmd.example)}</pre></div>`
            : "") +
          `</div>`
        : "";

      bodyHtml =
        `<div class="wb-pos">${isZh ? "蓝色边框表示当前 SPL 查询中正在使用的命令；点击任意方格查看官方 10.0.1 语法与示例。" : "Blue outline marks commands used in your active SPL query. Click any tile for 10.0.1 syntax."}</div>` +
        detailHtml +
        buckets
          .filter((b) => b.items.length > 0)
          .map(
            (b) =>
              `<section class="ref-stage-section">` +
              `<div class="wb-label">${escHtml(isZh ? b.titleZh : b.titleEn)} (${b.items.length})</div>` +
              `<div class="ref-tile-grid">` +
              b.items
                .map((c) => {
                  const inQuery = options.activeCommands.has(c.name);
                  const isSel = selectedCmd?.name === c.name;
                  return (
                    `<button type="button" class="ref-tile${inQuery ? " is-in-query" : ""}${isSel ? " is-selected" : ""}" data-ref-cmd="${escHtml(c.name)}">` +
                    `<span class="ref-tile-name">${escHtml(c.name)}</span>` +
                    `<span class="ref-tile-sub">${escHtml(c.summaryZh || c.shortdesc || c.type)}</span>` +
                    `</button>`
                  );
                })
                .join("") +
              `</div></section>`,
          )
          .join("");
    } else if (subTab === "functions") {
      const fns = REFERENCE_DATA.functions.filter(
        (f) => !q || f.name.includes(q) || f.category.toLowerCase().includes(q) || f.syntax.toLowerCase().includes(q),
      );
      const evalFns = fns.filter((f) => f.scope === "eval");
      const statsFns = fns.filter((f) => f.scope === "stats");
      const fnDetail = selectedFn
        ? `<div class="ref-detail-card">` +
          `<div class="ctx-query-head"><strong><code>${escHtml(selectedFn.syntax)}</code></strong><a href="${escHtml(selectedFn.docUrl)}" target="_blank" rel="noopener noreferrer">${isZh ? "官方函数手册 ↗" : "Official Docs ↗"}</a></div>` +
          `<div class="wb-pos">${escHtml(selectedFn.scope)} · ${escHtml(selectedFn.category)}</div>` +
          `</div>`
        : "";
      bodyHtml =
        fnDetail +
        `<section class="ref-stage-section"><div class="wb-label">eval / where 函数 (${evalFns.length})</div><div class="ref-tile-grid">` +
        evalFns
          .map(
            (f) =>
              `<button type="button" class="ref-tile${selectedFn?.name === f.name && selectedFn.scope === "eval" ? " is-selected" : ""}" data-ref-fn="eval::${escHtml(f.name)}">` +
              `<span class="ref-tile-name">${escHtml(f.name)}</span><span class="ref-tile-sub">${escHtml(f.syntax)}</span></button>`,
          )
          .join("") +
        `</div></section>` +
        `<section class="ref-stage-section"><div class="wb-label">stats / chart / timechart 聚合函数 (${statsFns.length})</div><div class="ref-tile-grid">` +
        statsFns
          .map(
            (f) =>
              `<button type="button" class="ref-tile${selectedFn?.name === f.name && selectedFn.scope === "stats" ? " is-selected" : ""}" data-ref-fn="stats::${escHtml(f.name)}">` +
              `<span class="ref-tile-name">${escHtml(f.name)}</span><span class="ref-tile-sub">${escHtml(f.syntax)}</span></button>`,
          )
          .join("") +
        `</div></section>`;
    } else {
      bodyHtml =
        `<div class="ref-grid">` +
        REFERENCE_DATA.grammarCards
          .map(
            (g) =>
              `<article class="ref-demo-card">` +
              `<strong style="font-size:13px">${escHtml(isZh ? g.titleZh : g.titleEn)}</strong>` +
              `<div class="wb-issue-body">${escHtml(isZh ? g.bodyZh : g.bodyEn)}</div>` +
              `</article>`,
          )
          .join("") +
        `</div>`;
    }

    container.innerHTML = `<div class="ctx-wrap">${subTabBar}${bodyHtml}</div>`;

    container.querySelectorAll<HTMLButtonElement>("[data-ref-sub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        subTab = btn.dataset.refSub as typeof subTab;
        draw();
      });
    });

    const searchInput = container.querySelector<HTMLInputElement>('[data-role="ref-search"]');
    searchInput?.addEventListener("input", () => {
      searchTerm = searchInput.value;
      const pos = searchInput.selectionStart ?? searchTerm.length;
      draw();
      const nextInp = container.querySelector<HTMLInputElement>('[data-role="ref-search"]');
      nextInp?.focus();
      nextInp?.setSelectionRange(pos, pos);
    });

    container.querySelectorAll<HTMLButtonElement>("[data-load-demo]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const d = REFERENCE_DATA.demos.find((x) => x.id === btn.dataset.loadDemo);
        if (d) options.onLoadDemo(d);
      });
    });

    container.querySelectorAll<HTMLButtonElement>("[data-ref-cmd]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedCmd = REFERENCE_DATA.commands.find((c) => c.name === btn.dataset.refCmd) ?? null;
        draw();
      });
    });

    container.querySelectorAll<HTMLButtonElement>("[data-ref-fn]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [scope, name] = (btn.dataset.refFn ?? "").split("::");
        selectedFn = REFERENCE_DATA.functions.find((f) => f.scope === scope && f.name === name) ?? null;
        draw();
      });
    });
  };

  draw();
}
