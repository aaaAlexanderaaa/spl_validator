// Role: Build the Editor-First SPL Studio DOM shell (single 46px bar, split CodeMirror + companion canvas, floating pills, and slide-over drawers).
import type { Locale } from "@spl-validator/core";
import { WORKBENCH_CSS } from "./styles.js";
import { WORKBENCH_EXTRA_CSS } from "./stylesExtra.js";
import { WORKBENCH_TOPOLOGY_CSS } from "./stylesTopology.js";
import { WORKBENCH_REF_CSS } from "./stylesRef.js";
import type { WorkbenchMode } from "./workbench.js";
import type { ReferenceDemoCase } from "./generated/referenceData.js";

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

let sharedSheets: CSSStyleSheet[] | null = null;
export function attachWorkbenchRoot(host: HTMLElement, useShadow: boolean): ShadowRoot | HTMLElement {
  if (!useShadow || typeof host.attachShadow !== "function") return host;
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open", delegatesFocus: true });
  if (typeof CSSStyleSheet !== "undefined") {
    if (!sharedSheets) {
      try {
        const s1 = new CSSStyleSheet();
        s1.replaceSync(WORKBENCH_CSS);
        const s2 = new CSSStyleSheet();
        s2.replaceSync(WORKBENCH_EXTRA_CSS);
        const s3 = new CSSStyleSheet();
        s3.replaceSync(WORKBENCH_TOPOLOGY_CSS);
        const s4 = new CSSStyleSheet();
        s4.replaceSync(WORKBENCH_REF_CSS);
        sharedSheets = [s1, s2, s3, s4];
      } catch {
        sharedSheets = null;
      }
    }
    if (sharedSheets && "adoptedStyleSheets" in shadow) {
      shadow.adoptedStyleSheets = sharedSheets;
      return shadow;
    }
  }
  if (!shadow.querySelector("style[data-spl-wb]")) {
    const st = document.createElement("style");
    st.dataset.splWb = "1";
    st.textContent = `${WORKBENCH_CSS}\n${WORKBENCH_EXTRA_CSS}\n${WORKBENCH_TOPOLOGY_CSS}\n${WORKBENCH_REF_CSS}`;
    shadow.appendChild(st);
  }
  return shadow;
}

export interface StudioShellConfig {
  title: string;
  mode: WorkbenchMode;
  locale: Locale;
  strict: boolean;
  foldAdjacent: boolean;
  compactLogicalView: boolean;
  showCanvas: boolean;
  studioHeight?: string;
  canvasHeight: number;
  demos: readonly ReferenceDemoCase[];
  hasReference: boolean;
}

export interface StudioShellCallbacks {
  onSelectDemo: (demo: ReferenceDemoCase) => void;
  onToggleLocale: () => void;
  onToggleStrict: () => void;
  onToggleCanvas: () => void;
  onToggleTray: () => void;
  onToggleMacroPreview: (expanded: boolean) => void;
  onOpenDrawer: (drawer: "env" | "ref" | null) => void;
  onToggleFold: () => void;
  onToggleCompact: () => void;
  onToggleFilterSheet: (open: boolean) => void;
  onPanDelta: (dx: number, dy: number) => void;
  onZoomFactor: (factor: number) => void;
  onFit: () => void;
  onExportSvg: () => void;
  onApplyAllFixes: () => void;
  onEscape: () => void;
}

export function buildStudioShell(cfg: StudioShellConfig, cb: StudioShellCallbacks): HTMLElement {
  const isZh = cfg.locale === "zh-CN";
  const isVisualizer = cfg.mode === "visualizer";
  const shell = document.createElement("section");
  shell.className = "wb-shell";
  shell.dataset.mode = cfg.mode;
  shell.style.setProperty("--spl-canvas-height", `${cfg.canvasHeight}px`);
  if (cfg.studioHeight) shell.style.setProperty("--spl-studio-height", cfg.studioHeight);
  shell.setAttribute("aria-label", cfg.title);

  const demoDropdownHtml =
    !isVisualizer && cfg.demos.length
      ? `<button type="button" class="wb-btn" data-action="toggle-demos" aria-expanded="false">${isZh ? "实战案例 ▾" : "Examples ▾"}</button>` +
        `<div class="st-demo-menu" data-role="demo-menu" hidden>` +
        cfg.demos
          .map(
            (d) =>
              `<button type="button" class="st-demo-item" data-pick-demo="${escHtml(d.id)}">` +
              `<div class="st-demo-item-top"><span>${escHtml(isZh ? d.titleZh : d.titleEn)}</span><span class="wb-cat-pill wb-cat-pill--perf">${escHtml(d.category.split("·")[0]!.trim())}</span></div>` +
              `<div class="st-demo-item-sub">${escHtml(isZh ? d.summaryZh : d.summaryEn)}</div>` +
              `</button>`,
          )
          .join("") +
        `</div>`
      : "";

  const editorPaneHtml = isVisualizer
    ? ""
    : `<div class="st-editor-pane" data-role="editor-pane">` +
      `<div class="st-editor-subbar">` +
      `<span class="wb-pos" data-role="stage-meta"></span>` +
      `<div class="wb-controls">` +
      `<div class="wb-tabs" data-role="macro-switch" hidden>` +
      `<button type="button" class="wb-tab" data-mac-view="orig" aria-selected="true">${isZh ? "原始 SPL" : "Original"}</button>` +
      `<button type="button" class="wb-tab" data-mac-view="exp" aria-selected="false">${isZh ? "展开预览" : "Expanded"}</button>` +
      `</div>` +
      `<button type="button" class="wb-btn wb-btn--ghost" data-action="toggle-strict" aria-pressed="${cfg.strict}">${isZh ? "严格校验" : "Strict"}</button>` +
      `</div>` +
      `</div>` +
      `<div class="st-cm-host" data-role="cm-host"></div>` +
      `<div class="st-tray" data-role="diag-tray" hidden></div>` +
      `<div class="st-statusbar">` +
      `<div class="wb-controls" data-role="status-counts"></div>` +
      `<div class="wb-controls">` +
      `<button type="button" class="wb-btn wb-btn--primary" data-action="quick-fix" hidden></button>` +
      `<button type="button" class="wb-btn wb-btn--ghost" data-action="toggle-tray">${isZh ? "问题面板 ▴" : "Problems ▴"}</button>` +
      `</div>` +
      `</div>` +
      `</div>` +
      `<div class="st-divider" data-role="divider" title="${isZh ? "拖动调整编辑器与画布宽度" : "Drag to resize"}"></div>`;

  shell.innerHTML =
    `<header class="st-topbar">` +
    `<div class="wb-brand">` +
    `<h2 class="wb-title">${escHtml(cfg.title)}</h2>` +
    demoDropdownHtml +
    `<button type="button" class="wb-status-pill" data-role="status" data-state="valid"></button>` +
    `</div>` +
    `<div class="wb-controls">` +
    (!isVisualizer
      ? `<button type="button" class="wb-btn" data-action="open-env">${isZh ? "环境与配置" : "Env & Conf"}</button>` +
        (cfg.hasReference ? `<button type="button" class="wb-btn" data-action="open-ref">${isZh ? "经典 SPL 速查" : "Reference"}</button>` : "") +
        `<button type="button" class="wb-btn" data-action="toggle-canvas" aria-pressed="${cfg.showCanvas}">${isZh ? (cfg.showCanvas ? "隐藏画布" : "显示画布") : cfg.showCanvas ? "Hide Graph" : "Show Graph"}</button>`
      : "") +
    `<button type="button" class="wb-btn wb-btn--ghost" data-action="toggle-locale">${isZh ? "EN" : "中文"}</button>` +
    `</div>` +
    `</header>` +
    `<div class="st-split${cfg.showCanvas ? "" : " is-canvas-hidden"}" data-role="split">` +
    editorPaneHtml +
    `<div class="st-canvas-pane" data-role="canvas-pane">` +
    `<div class="st-canvas-subbar" role="toolbar" aria-label="${isZh ? "画布工具" : "Canvas tools"}">` +
    `<span class="wb-pos">${isZh ? "执行拓扑 · 点击定位，悬停追血缘" : "Topology · click node or hover field"}</span>` +
    `<div class="wb-controls">` +
    `<button type="button" class="wb-btn" data-action="toggle-fold" aria-pressed="${cfg.foldAdjacent}">${isZh ? "合并 eval" : "Fold eval"}</button>` +
    `<button type="button" class="wb-btn" data-action="open-filters" data-role="float-filter-btn">${isZh ? "过滤全景" : "Filters"}</button>` +
    `<span class="st-float-sep"></span>` +
    `<button type="button" class="wb-btn wb-btn--ghost" data-action="zoom-out" aria-label="Zoom out">−</button>` +
    `<button type="button" class="wb-btn wb-btn--ghost" data-action="fit" data-role="zoom-label">100%</button>` +
    `<button type="button" class="wb-btn wb-btn--ghost" data-action="zoom-in" aria-label="Zoom in">+</button>` +
    `<button type="button" class="wb-btn" data-action="export-svg">SVG</button>` +
    `</div>` +
    `</div>` +
    `<div class="tp-canvas-wrap">` +
    `<div class="tp-viewport" data-role="viewport">` +
    `<div class="tp-zoom-wrap" data-role="stage"></div>` +
    `</div>` +
    `</div>` +
    `<div class="st-filter-sheet" data-role="filter-sheet" hidden>` +
    `<div class="st-filter-sheet-head">` +
    `<strong style="font-size:12.5px">${isZh ? "过滤逻辑全景 · 范围 / 命中 / 排除 / 单阶段试算" : "Filter Logic Overview · Scope / Match / Exclude / Simulate"}</strong>` +
    `<button type="button" class="wb-btn" data-action="close-filters">${isZh ? "← 返回拓扑图" : "← Back to Topology"}</button>` +
    `</div>` +
    `<div class="st-filter-sheet-body" data-role="filter-body"></div>` +
    `</div>` +
    `<div class="wb-provenance" data-role="provenance"></div>` +
    (isVisualizer ? `<div class="st-tray" data-role="diag-tray" hidden></div>` : "") +
    `</div>` +
    `</div>` +
    `<div class="st-drawer-backdrop" data-role="drawer-backdrop" hidden>` +
    `<aside class="st-drawer" data-role="drawer" role="dialog" aria-modal="true">` +
    `<div class="st-drawer-head">` +
    `<div class="wb-controls" data-role="drawer-head-left"></div>` +
    `<button type="button" class="wb-btn" data-action="close-drawer" aria-label="Close">×</button>` +
    `</div>` +
    `<div class="st-drawer-body" data-role="drawer-body"></div>` +
    `</aside>` +
    `</div>`;

  // Wire topbar & demo menu
  const demoBtn = shell.querySelector<HTMLButtonElement>('[data-action="toggle-demos"]');
  const demoMenu = shell.querySelector<HTMLElement>('[data-role="demo-menu"]');
  demoBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = demoMenu?.hidden ?? true;
    if (demoMenu) demoMenu.hidden = !open;
    demoBtn.setAttribute("aria-expanded", String(open));
  });
  shell.querySelectorAll<HTMLButtonElement>("[data-pick-demo]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const found = cfg.demos.find((d) => d.id === btn.dataset.pickDemo);
      if (demoMenu) demoMenu.hidden = true;
      demoBtn?.setAttribute("aria-expanded", "false");
      if (found) cb.onSelectDemo(found);
    });
  });
  shell.addEventListener("click", (e) => {
    if (demoMenu && !demoMenu.hidden && !(e.target as Element)?.closest('[data-role="demo-menu"], [data-action="toggle-demos"]')) {
      demoMenu.hidden = true;
      demoBtn?.setAttribute("aria-expanded", "false");
    }
  });

  // Wire buttons
  shell.querySelector('[data-role="status"]')?.addEventListener("click", cb.onToggleTray);
  shell.querySelector('[data-action="toggle-locale"]')?.addEventListener("click", cb.onToggleLocale);
  shell.querySelector('[data-action="toggle-strict"]')?.addEventListener("click", cb.onToggleStrict);
  shell.querySelector('[data-action="toggle-canvas"]')?.addEventListener("click", cb.onToggleCanvas);
  shell.querySelector('[data-action="toggle-tray"]')?.addEventListener("click", cb.onToggleTray);
  shell.querySelector('[data-action="quick-fix"]')?.addEventListener("click", cb.onApplyAllFixes);
  shell.querySelector('[data-action="open-env"]')?.addEventListener("click", () => cb.onOpenDrawer("env"));
  shell.querySelector('[data-action="open-ref"]')?.addEventListener("click", () => cb.onOpenDrawer("ref"));
  shell.querySelector('[data-action="close-drawer"]')?.addEventListener("click", () => cb.onOpenDrawer(null));
  shell.querySelector('[data-role="drawer-backdrop"]')?.addEventListener("click", (e) => {
    if (e.target === e.currentTarget) cb.onOpenDrawer(null);
  });

  shell.querySelectorAll<HTMLButtonElement>("[data-mac-view]").forEach((btn) => {
    btn.addEventListener("click", () => cb.onToggleMacroPreview(btn.dataset.macView === "exp"));
  });

  shell.querySelector('[data-action="toggle-fold"]')?.addEventListener("click", cb.onToggleFold);
  shell.querySelector('[data-action="toggle-compact"]')?.addEventListener("click", cb.onToggleCompact);
  shell.querySelector('[data-action="open-filters"]')?.addEventListener("click", () => cb.onToggleFilterSheet(true));
  shell.querySelector('[data-action="close-filters"]')?.addEventListener("click", () => cb.onToggleFilterSheet(false));
  shell.querySelector('[data-action="fit"]')?.addEventListener("click", cb.onFit);
  shell.querySelector('[data-action="zoom-in"]')?.addEventListener("click", () => cb.onZoomFactor(1.18));
  shell.querySelector('[data-action="zoom-out"]')?.addEventListener("click", () => cb.onZoomFactor(1 / 1.18));
  shell.querySelector('[data-action="export-svg"]')?.addEventListener("click", cb.onExportSvg);

  // Draggable split divider
  const divider = shell.querySelector<HTMLElement>('[data-role="divider"]');
  const splitEl = shell.querySelector<HTMLElement>('[data-role="split"]');
  if (divider && splitEl) {
    let resizing = false;
    divider.addEventListener("pointerdown", (e) => {
      resizing = true;
      divider.classList.add("is-dragging");
      divider.setPointerCapture(e.pointerId);
    });
    divider.addEventListener("pointermove", (e) => {
      if (!resizing) return;
      const rect = splitEl.getBoundingClientRect();
      const pct = Math.max(28, Math.min(76, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
      splitEl.style.setProperty("--spl-split-left", `${pct.toFixed(1)}%`);
    });
    divider.addEventListener("pointerup", () => {
      if (!resizing) return;
      resizing = false;
      divider.classList.remove("is-dragging");
      cb.onFit();
    });
  }

  // Ctrl/Cmd + wheel zoom on natural-scrolling spatial viewport (normal wheel scrolls cleanly!)
  const vp = shell.querySelector<HTMLElement>('[data-role="viewport"]');
  if (vp) {
    vp.addEventListener(
      "wheel",
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        cb.onZoomFactor(e.deltaY < 0 ? 1.1 : 0.91);
      },
      { passive: false },
    );
  }

  // Keyboard shortcuts: Escape closes drawers/filter sheet/focus; Cmd/Ctrl+K toggles demo picker
  shell.addEventListener("keydown", (e) => {
    if (e.key === "Escape") cb.onEscape();
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && demoMenu) {
      e.preventDefault();
      demoMenu.hidden = !demoMenu.hidden;
    }
  });

  return shell;
}

export function bindDiagramInteractions(
  stageEl: HTMLElement,
  handlers: {
    onToggleField: (field: string | null) => void;
    onToggleFoldGroup: (groupId: string) => void;
    onOpenFilterStage: (stageIdx: number) => void;
    onOpenDiagStage: (stageIdx: number) => void;
  },
): void {
  stageEl.querySelectorAll<SVGElement>(".spl-node").forEach((nodeEl) => {
    const field = nodeEl.dataset.field ?? null;
    nodeEl.addEventListener("click", (e) => {
      e.stopPropagation();
      handlers.onToggleField(field);
    });
    nodeEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handlers.onToggleField(field);
      }
    });
  });
  stageEl.querySelectorAll<SVGElement>(".spl-stage-folded").forEach((el) => {
    el.style.cursor = "pointer";
    el.addEventListener("click", (e) => {
      if ((e.target as Element)?.closest(".spl-node, .spl-stage-diag")) return;
      if (el.dataset.groupId) handlers.onToggleFoldGroup(el.dataset.groupId);
    });
  });
  stageEl.querySelectorAll<SVGElement>(".spl-stage-filter").forEach((el) => {
    const open = (e: Event) => {
      e.stopPropagation();
      handlers.onOpenFilterStage(Number(el.dataset.filterStage));
    };
    el.addEventListener("click", open);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open(e);
      }
    });
  });
  stageEl.querySelectorAll<SVGElement>(".spl-stage-diag").forEach((el) => {
    const open = (e: Event) => {
      e.stopPropagation();
      handlers.onOpenDiagStage(Number(el.dataset.stage));
    };
    el.addEventListener("click", open);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open(e);
      }
    });
  });
}

export function downloadSvgFile(svg: string, filename = "spl-lineage.svg"): void {
  if (!svg || typeof Blob === "undefined") return;
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
