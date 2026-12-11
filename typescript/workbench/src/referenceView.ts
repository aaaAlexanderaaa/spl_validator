// Role: Master-Detail Splunk 10.0 Reference Hub with persistent instant search, cross-tab hit counts, keyboard nav, and copy/insert actions.
import type { Locale } from "@spl-validator/core";
import { REFERENCE_DATA } from "./generated/referenceData.js";
import type { ReferenceCommandEntry, ReferenceDemoCase, ReferenceFunctionEntry } from "./generated/referenceData.js";
import {
  FUNCTION_QUICK_NOTES,
  POPULAR_COMMANDS,
  classifyFunctionTopic,
  commandTypeLabel,
  copyWithFeedback,
  formatInlineBackticks,
  isPopularFunction,
  renderCommandDetailHtml,
  renderFunctionDetailHtml,
} from "./referenceHelpers.js";
import type { FunctionTopic } from "./referenceHelpers.js";

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export interface ReferencePanelOptions {
  locale: Locale;
  activeCommands: ReadonlySet<string>;
  initialSubTab?: "demos" | "commands" | "functions" | "grammar";
  onLoadDemo: (demo: ReferenceDemoCase) => void;
  onInsertSnippet?: (snippet: string) => void;
}

type RefSubTab = "commands" | "functions" | "grammar" | "demos";
type CmdFilter = "active" | "popular" | "all" | "generating" | "streaming" | "transforming";

export function renderReferencePanel(container: HTMLElement, options: ReferencePanelOptions): void {
  const isZh = options.locale === "zh-CN";
  let subTab: RefSubTab = options.initialSubTab ?? "commands";
  let searchTerm = "";
  let cmdFilter: CmdFilter = options.activeCommands.size > 0 ? "popular" : "popular";
  let fnTopic: FunctionTopic = "popular";

  const defaultCmd =
    REFERENCE_DATA.commands.find((c) => options.activeCommands.has(c.name)) ??
    REFERENCE_DATA.commands.find((c) => c.name === "stats") ??
    REFERENCE_DATA.commands[0] ??
    null;
  let selectedCmd: ReferenceCommandEntry | null = defaultCmd;
  let selectedFn: ReferenceFunctionEntry | null =
    REFERENCE_DATA.functions.find((f) => f.name === "match") ?? REFERENCE_DATA.functions[0] ?? null;

  // Build persistent shell once so typing in search NEVER tears down focus or scroll!
  container.innerHTML =
    `<div class="ref-shell">` +
    `<div class="ref-header">` +
    `<div class="ref-search-row">` +
    `<input type="search" class="ref-search-input" data-role="ref-search" placeholder="${
      isZh ? "全局检索命令、函数、别名或中文用途（↑↓ 切换条目）…" : "Search commands, functions, aliases (↑↓ to navigate)…"
    }" />` +
    `<span class="wb-pos">Splunk ${escHtml(REFERENCE_DATA.splunkVersion)}</span>` +
    `</div>` +
    `<div class="ref-nav-row">` +
    `<div class="wb-tabs" role="tablist" data-role="ref-tabs"></div>` +
    `<span class="wb-pos" data-role="ref-hint"></span>` +
    `</div>` +
    `</div>` +
    `<div class="ref-body" data-role="ref-body"></div>` +
    `</div>`;

  const searchInput = container.querySelector<HTMLInputElement>('[data-role="ref-search"]')!;
  const tabsEl = container.querySelector<HTMLElement>('[data-role="ref-tabs"]')!;
  const hintEl = container.querySelector<HTMLElement>('[data-role="ref-hint"]')!;
  const bodyEl = container.querySelector<HTMLElement>('[data-role="ref-body"]')!;

  const matchCommands = (q: string) =>
    REFERENCE_DATA.commands.filter((c) => {
      if (!q) return true;
      return (
        c.name.includes(q) ||
        c.summaryZh.toLowerCase().includes(q) ||
        c.shortdesc.toLowerCase().includes(q) ||
        c.aliases.some((a) => a.includes(q))
      );
    });

  const matchFunctions = (q: string) =>
    REFERENCE_DATA.functions.filter((f) => {
      if (!q) return true;
      const note = FUNCTION_QUICK_NOTES[f.name.toLowerCase()];
      return (
        f.name.includes(q) ||
        f.syntax.toLowerCase().includes(q) ||
        f.scope.includes(q) ||
        Boolean(note && (note.zh.toLowerCase().includes(q) || note.en.toLowerCase().includes(q)))
      );
    });

  const matchGrammar = (q: string) =>
    REFERENCE_DATA.grammarCards.filter(
      (g) => !q || g.titleZh.toLowerCase().includes(q) || g.titleEn.toLowerCase().includes(q) || g.bodyZh.toLowerCase().includes(q),
    );

  const matchDemos = (q: string) =>
    REFERENCE_DATA.demos.filter(
      (d) =>
        !q ||
        d.titleZh.toLowerCase().includes(q) ||
        d.titleEn.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        d.spl.toLowerCase().includes(q),
    );

  const renderCommandDetail = (cmd: ReferenceCommandEntry | null) =>
    renderCommandDetailHtml(cmd, isZh, options.activeCommands, Boolean(options.onInsertSnippet));

  const renderFunctionDetail = (fn: ReferenceFunctionEntry | null) =>
    renderFunctionDetailHtml(fn, isZh, Boolean(options.onInsertSnippet));

  const bindDetailActions = (root: HTMLElement) => {
    root.querySelectorAll<HTMLButtonElement>("[data-copy-text]").forEach((btn) => {
      btn.addEventListener("click", () => copyWithFeedback(btn.dataset.copyText ?? "", btn, isZh));
    });
    root.querySelectorAll<HTMLButtonElement>("[data-insert-snip]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const snip = btn.dataset.insertSnip ?? "";
        if (snip && options.onInsertSnippet) {
          options.onInsertSnippet(snip);
          btn.textContent = isZh ? "已插入 ✓" : "Inserted ✓";
          btn.classList.add("is-copied");
          window.setTimeout(() => {
            btn.textContent = isZh ? "插入编辑器" : "Insert";
            btn.classList.remove("is-copied");
          }, 1100);
        }
      });
    });
    root.querySelectorAll<HTMLButtonElement>("[data-jump-cmd]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = REFERENCE_DATA.commands.find((c) => c.name === btn.dataset.jumpCmd);
        if (found) {
          selectedCmd = found;
          if (cmdFilter !== "all" && !POPULAR_COMMANDS.has(found.name)) cmdFilter = "all";
          drawBody();
        }
      });
    });
  };

  let visibleKeys: string[] = [];

  const drawBody = () => {
    const q = searchTerm.trim().toLowerCase();
    const matchedCmds = matchCommands(q);
    const matchedFns = matchFunctions(q);
    const matchedGram = matchGrammar(q);
    const matchedDemos = matchDemos(q);

    // Update top tabs with live search counts
    const tabs: Array<{ key: RefSubTab; label: string; count: number }> = [
      { key: "commands", label: isZh ? "命令" : "Commands", count: matchedCmds.length },
      { key: "functions", label: isZh ? "函数" : "Functions", count: matchedFns.length },
      { key: "grammar", label: isZh ? "语法陷阱" : "Traps", count: matchedGram.length },
      { key: "demos", label: isZh ? "实战案例" : "Demos", count: matchedDemos.length },
    ];
    tabsEl.innerHTML = tabs
      .map(
        (t) =>
          `<button type="button" class="wb-tab" data-ref-sub="${t.key}" aria-selected="${subTab === t.key}">${escHtml(t.label)} (${t.count})</button>`,
      )
      .join("");
    tabsEl.querySelectorAll<HTMLButtonElement>("[data-ref-sub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        subTab = btn.dataset.refSub as RefSubTab;
        drawBody();
      });
    });

    hintEl.textContent =
      subTab === "commands"
        ? (isZh ? "右侧常驻语法 · 支持复制与直接插入编辑器" : "Always-visible syntax · copy or insert")
        : subTab === "functions"
          ? (isZh ? "区分 eval/where 与 stats 函数作用域" : "eval/where vs stats function scopes")
          : "";

    visibleKeys = [];

    if (subTab === "commands") {
      const list = q
        ? matchedCmds
        : matchedCmds.filter((c) => {
            if (cmdFilter === "active") return options.activeCommands.has(c.name);
            if (cmdFilter === "popular") return POPULAR_COMMANDS.has(c.name) || options.activeCommands.has(c.name);
            if (cmdFilter === "generating") return c.type === "generating";
            if (cmdFilter === "transforming") return c.type === "transforming";
            if (cmdFilter === "streaming") return c.type !== "generating" && c.type !== "transforming";
            return true;
          });
      // Put commands used in current query at the very top when browsing popular/all
      const sorted = [...list].sort((a, b) => {
        const aIn = options.activeCommands.has(a.name) ? 0 : 1;
        const bIn = options.activeCommands.has(b.name) ? 0 : 1;
        return aIn - bIn || a.name.localeCompare(b.name);
      });
      if (!selectedCmd || (sorted.length && !sorted.some((c) => c.name === selectedCmd!.name))) {
        selectedCmd = sorted[0] ?? null;
      }
      visibleKeys = sorted.map((c) => c.name);

      const activeInRefCount = REFERENCE_DATA.commands.filter((c) => options.activeCommands.has(c.name)).length;
      const filters: Array<{ k: CmdFilter; label: string }> = [
        ...(activeInRefCount > 0 ? [{ k: "active" as const, label: isZh ? `当前 (${activeInRefCount})` : `Active (${activeInRefCount})` }] : []),
        { k: "popular", label: isZh ? "高频常用" : "Popular" },
        { k: "all", label: isZh ? `全部 ${REFERENCE_DATA.commandCount}` : `All ${REFERENCE_DATA.commandCount}` },
        { k: "generating", label: isZh ? "生成" : "Gen" },
        { k: "streaming", label: isZh ? "流式" : "Stream" },
        { k: "transforming", label: isZh ? "聚合" : "Trans" },
      ];

      const crossHint =
        !sorted.length && q && matchedFns.length > 0
          ? `<div class="ref-cross-hint"><span>${isZh ? `命令中无匹配，但在「函数」中找到 ${matchedFns.length} 项` : `0 commands matched, ${matchedFns.length} found in Functions`}</span><button type="button" class="wb-btn wb-btn--primary" data-switch-sub="functions">${isZh ? "切到函数查看 →" : "View Functions →"}</button></div>`
          : !sorted.length
            ? `<div class="wb-empty">${isZh ? "未找到匹配命令" : "No matching commands"}</div>`
            : "";

      bodyEl.innerHTML =
        `<div class="ref-split">` +
        `<div class="ref-list-col">` +
        (!q
          ? `<div class="ref-filter-strip">${filters
              .map((f) => `<button type="button" class="ref-fchip" data-cmd-filter="${f.k}" aria-pressed="${cmdFilter === f.k}">${escHtml(f.label)}</button>`)
              .join("")}</div>`
          : "") +
        `<div class="ref-list-scroll" data-role="ref-list">` +
        (sorted.length
          ? sorted
              .map((c) => {
                const inQ = options.activeCommands.has(c.name);
                const isSel = selectedCmd?.name === c.name;
                return (
                  `<button type="button" class="ref-row${isSel ? " is-selected" : ""}" data-ref-cmd="${escHtml(c.name)}">` +
                  `<div class="ref-row-top">` +
                  `<span class="ref-row-name">${escHtml(c.name)}</span>` +
                  `<span class="ref-row-badge${inQ ? " ref-row-badge--active" : ""}">${escHtml(inQ ? (isZh ? "当前" : "active") : commandTypeLabel(c.type, isZh))}</span>` +
                  `</div>` +
                  `<span class="ref-row-sub">${escHtml(c.summaryZh || c.shortdesc)}</span>` +
                  `</button>`
                );
              })
              .join("")
          : crossHint) +
        `</div></div>` +
        `<div class="ref-detail-col" data-role="ref-detail">${renderCommandDetail(selectedCmd)}</div>` +
        `</div>`;

      bodyEl.querySelectorAll<HTMLButtonElement>("[data-cmd-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          cmdFilter = btn.dataset.cmdFilter as CmdFilter;
          drawBody();
        });
      });
      bodyEl.querySelectorAll<HTMLButtonElement>("[data-ref-cmd]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedCmd = REFERENCE_DATA.commands.find((c) => c.name === btn.dataset.refCmd) ?? null;
          bodyEl.querySelectorAll(".ref-row").forEach((r) => r.classList.toggle("is-selected", (r as HTMLElement).dataset.refCmd === selectedCmd?.name));
          const det = bodyEl.querySelector<HTMLElement>('[data-role="ref-detail"]');
          if (det) { det.innerHTML = renderCommandDetail(selectedCmd); bindDetailActions(det); }
        });
      });
      bodyEl.querySelector<HTMLButtonElement>("[data-switch-sub]")?.addEventListener("click", (e) => {
        subTab = (e.currentTarget as HTMLButtonElement).dataset.switchSub as RefSubTab;
        drawBody();
      });
      const det = bodyEl.querySelector<HTMLElement>('[data-role="ref-detail"]');
      if (det) bindDetailActions(det);
      return;
    }

    if (subTab === "functions") {
      const list = q
        ? matchedFns
        : matchedFns.filter((f) => {
            if (fnTopic === "all") return true;
            if (fnTopic === "popular") return isPopularFunction(f);
            return classifyFunctionTopic(f) === fnTopic;
          });
      if (!selectedFn || (list.length && !list.some((f) => f.name === selectedFn!.name && f.scope === selectedFn!.scope))) {
        selectedFn = list[0] ?? null;
      }
      visibleKeys = list.map((f) => `${f.scope}::${f.name}`);

      const topics: Array<{ k: FunctionTopic; label: string }> = [
        { k: "popular", label: isZh ? "高频常用" : "Popular" },
        { k: "all", label: isZh ? `全部 ${REFERENCE_DATA.functionCount}` : `All ${REFERENCE_DATA.functionCount}` },
        { k: "text", label: isZh ? "文本/正则" : "Text/Regex" },
        { k: "json", label: "JSON" },
        { k: "cond", label: isZh ? "条件/空值" : "Cond/Null" },
        { k: "mv", label: isZh ? "多值 mv" : "Multivalue" },
        { k: "time", label: isZh ? "时间" : "Time" },
        { k: "math", label: isZh ? "数学/转换" : "Math/Type" },
        { k: "stats", label: isZh ? "stats 聚合" : "Stats" },
      ];

      const crossHint =
        !list.length && q && matchedCmds.length > 0
          ? `<div class="ref-cross-hint"><span>${isZh ? `函数中无匹配，但在「命令」中找到 ${matchedCmds.length} 项` : `0 functions matched, ${matchedCmds.length} found in Commands`}</span><button type="button" class="wb-btn wb-btn--primary" data-switch-sub="commands">${isZh ? "切到命令查看 →" : "View Commands →"}</button></div>`
          : !list.length
            ? `<div class="wb-empty">${isZh ? "未找到匹配函数" : "No matching functions"}</div>`
            : "";

      bodyEl.innerHTML =
        `<div class="ref-split">` +
        `<div class="ref-list-col">` +
        (!q
          ? `<div class="ref-filter-strip">${topics
              .map((t) => `<button type="button" class="ref-fchip" data-fn-topic="${t.k}" aria-pressed="${fnTopic === t.k}">${escHtml(t.label)}</button>`)
              .join("")}</div>`
          : "") +
        `<div class="ref-list-scroll" data-role="ref-list">` +
        (list.length
          ? list
              .map((f) => {
                const key = `${f.scope}::${f.name}`;
                const isSel = selectedFn?.name === f.name && selectedFn.scope === f.scope;
                const note = FUNCTION_QUICK_NOTES[f.name.toLowerCase()];
                return (
                  `<button type="button" class="ref-row${isSel ? " is-selected" : ""}" data-ref-fn="${escHtml(key)}">` +
                  `<div class="ref-row-top">` +
                  `<span class="ref-row-name">${escHtml(f.name)}</span>` +
                  `<span class="ref-row-badge">${escHtml(f.scope)}</span>` +
                  `</div>` +
                  `<span class="ref-row-sub">${escHtml(note ? (isZh ? note.zh : note.en) : f.syntax)}</span>` +
                  `</button>`
                );
              })
              .join("")
          : crossHint) +
        `</div></div>` +
        `<div class="ref-detail-col" data-role="ref-detail">${renderFunctionDetail(selectedFn)}</div>` +
        `</div>`;

      bodyEl.querySelectorAll<HTMLButtonElement>("[data-fn-topic]").forEach((btn) => {
        btn.addEventListener("click", () => {
          fnTopic = btn.dataset.fnTopic as FunctionTopic;
          drawBody();
        });
      });
      bodyEl.querySelectorAll<HTMLButtonElement>("[data-ref-fn]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const [sc, nm] = (btn.dataset.refFn ?? "").split("::");
          selectedFn = REFERENCE_DATA.functions.find((f) => f.scope === sc && f.name === nm) ?? null;
          bodyEl.querySelectorAll(".ref-row").forEach((r) => r.classList.toggle("is-selected", (r as HTMLElement).dataset.refFn === btn.dataset.refFn));
          const det = bodyEl.querySelector<HTMLElement>('[data-role="ref-detail"]');
          if (det) { det.innerHTML = renderFunctionDetail(selectedFn); bindDetailActions(det); }
        });
      });
      bodyEl.querySelector<HTMLButtonElement>("[data-switch-sub]")?.addEventListener("click", (e) => {
        subTab = (e.currentTarget as HTMLButtonElement).dataset.switchSub as RefSubTab;
        drawBody();
      });
      const det = bodyEl.querySelector<HTMLElement>('[data-role="ref-detail"]');
      if (det) bindDetailActions(det);
      return;
    }

    if (subTab === "grammar") {
      bodyEl.innerHTML =
        `<div class="ref-scroll-body"><div class="ref-grid">` +
        (matchedGram.length
          ? matchedGram
              .map(
                (g) =>
                  `<article class="ref-demo-card">` +
                  `<strong style="font-size:13px">${escHtml(isZh ? g.titleZh : g.titleEn)}</strong>` +
                  `<div class="ref-grammar-body">${formatInlineBackticks(isZh ? g.bodyZh : g.bodyEn)}</div>` +
                  `</article>`,
              )
              .join("")
          : `<div class="wb-empty">${isZh ? "无匹配条目" : "No matching traps"}</div>`) +
        `</div></div>`;
      return;
    }

    // Demos tab
    bodyEl.innerHTML =
      `<div class="ref-scroll-body"><div class="ref-grid">` +
      (matchedDemos.length
        ? matchedDemos
            .map(
              (d) =>
                `<article class="ref-demo-card">` +
                `<div class="ctx-query-head">` +
                `<span class="wb-cat-pill wb-cat-pill--perf">${escHtml(d.category)}</span>` +
                `<button type="button" class="wb-btn wb-btn--primary" data-load-demo="${escHtml(d.id)}">${isZh ? "载入分析" : "Load"}</button>` +
                `</div>` +
                `<strong style="font-size:13px">${escHtml(isZh ? d.titleZh : d.titleEn)}</strong>` +
                `<div class="ctx-query-desc">${escHtml(isZh ? d.summaryZh : d.summaryEn)}</div>` +
                `<pre class="ctx-query-pre">${escHtml(d.spl.split("\n").slice(0, 4).join("\n") + (d.spl.split("\n").length > 4 ? "\n…" : ""))}</pre>` +
                `</article>`,
            )
            .join("")
        : `<div class="wb-empty">${isZh ? "未找到匹配案例" : "No matching demos"}</div>`) +
      `</div></div>`;

    bodyEl.querySelectorAll<HTMLButtonElement>("[data-load-demo]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const d = REFERENCE_DATA.demos.find((x) => x.id === btn.dataset.loadDemo);
        if (d) options.onLoadDemo(d);
      });
    });
  };

  searchInput.addEventListener("input", () => {
    searchTerm = searchInput.value;
    drawBody();
  });

  // Keyboard ↑/↓ navigation inside list directly from search box!
  searchInput.addEventListener("keydown", (e) => {
    if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || !visibleKeys.length) return;
    e.preventDefault();
    const curKey = subTab === "commands" ? (selectedCmd?.name ?? "") : subTab === "functions" ? `${selectedFn?.scope ?? ""}::${selectedFn?.name ?? ""}` : "";
    const curIdx = Math.max(0, visibleKeys.indexOf(curKey));
    const nextIdx = e.key === "ArrowDown" ? Math.min(visibleKeys.length - 1, curIdx + 1) : Math.max(0, curIdx - 1);
    const nextKey = visibleKeys[nextIdx]!;
    if (subTab === "commands") {
      selectedCmd = REFERENCE_DATA.commands.find((c) => c.name === nextKey) ?? selectedCmd;
      const row = bodyEl.querySelector<HTMLElement>(`[data-ref-cmd="${CSS.escape(nextKey)}"]`);
      bodyEl.querySelectorAll(".ref-row").forEach((r) => r.classList.toggle("is-selected", r === row));
      row?.scrollIntoView({ block: "nearest" });
      const det = bodyEl.querySelector<HTMLElement>('[data-role="ref-detail"]');
      if (det) { det.innerHTML = renderCommandDetail(selectedCmd); bindDetailActions(det); }
    } else if (subTab === "functions") {
      const [sc, nm] = nextKey.split("::");
      selectedFn = REFERENCE_DATA.functions.find((f) => f.scope === sc && f.name === nm) ?? selectedFn;
      const row = bodyEl.querySelector<HTMLElement>(`[data-ref-fn="${CSS.escape(nextKey)}"]`);
      bodyEl.querySelectorAll(".ref-row").forEach((r) => r.classList.toggle("is-selected", r === row));
      row?.scrollIntoView({ block: "nearest" });
      const det = bodyEl.querySelector<HTMLElement>('[data-role="ref-detail"]');
      if (det) { det.innerHTML = renderFunctionDetail(selectedFn); bindDetailActions(det); }
    }
  });

  drawBody();
  window.requestAnimationFrame(() => searchInput.focus());
}
