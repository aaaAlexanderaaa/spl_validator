// Role: Markmap-style SplWorkbench controller with Shadow DOM isolation, Focus+Context pan/zoom lineage canvas, and tab views.
import { validate, parseMacrosConf } from "@spl-validator/core";
import type { FieldLineageGraph, ProjectContext, ValidationResult } from "@spl-validator/core";
import { WORKBENCH_CSS } from "./styles.js";
import { renderLineageSvg } from "./diagramSvg.js";
import { renderMacroDiffPanel } from "./macroDiffView.js";
import { renderDiagnosticsPanel } from "./diagnosticsView.js";
import { renderContextPanel } from "./contextView.js";
import { computeConnectedGraph, renderProvenanceBar } from "./provenanceView.js";

export type WorkbenchMode = "workbench" | "visualizer" | "compact";
export type WorkbenchTab = "lineage" | "diagnostics" | "macros" | "context";

export interface SplWorkbenchOptions {
  spl?: string;
  mode?: WorkbenchMode;
  initialTab?: WorkbenchTab;
  strict?: boolean;
  context?: ProjectContext;
  rawMacrosConf?: string;
  title?: string;
  canvasHeight?: number;
  shadow?: boolean;
  onChange?: (spl: string, result: ValidationResult) => void;
}

let sharedSheet: CSSStyleSheet | null = null;
function getSharedStyleSheet(): CSSStyleSheet | null {
  if (typeof CSSStyleSheet === "undefined") return null;
  if (!sharedSheet) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(WORKBENCH_CSS);
      sharedSheet = sheet;
    } catch {
      return null;
    }
  }
  return sharedSheet;
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class SplWorkbench {
  private host: HTMLElement;
  private root: ShadowRoot | HTMLElement;
  private spl: string;
  private mode: WorkbenchMode;
  private activeTab: WorkbenchTab;
  private strict: boolean;
  private context: ProjectContext;
  private rawMacrosConf: string;
  private title: string;
  private canvasHeight: number;
  private onChange?: (spl: string, result: ValidationResult) => void;
  private lastResult: ValidationResult;
  private lastSvg = "";
  private lastSvgW = 420;
  private lastSvgH = 120;
  private focusedField: string | null = null;
  private panX = 12;
  private panY = 12;
  private zoom = 1;
  private destroyed = false;

  static create(target: string | HTMLElement, options?: SplWorkbenchOptions): SplWorkbench {
    const el = typeof target === "string" ? document.querySelector<HTMLElement>(target) : target;
    if (!el) throw new Error(`SplWorkbench mount target not found: ${String(target)}`);
    return new SplWorkbench(el, options);
  }

  constructor(host: HTMLElement, options?: SplWorkbenchOptions) {
    this.host = host;
    this.spl = options?.spl ?? "";
    this.mode = options?.mode ?? "workbench";
    this.activeTab = options?.initialTab ?? "lineage";
    this.strict = options?.strict ?? true;
    this.rawMacrosConf = options?.rawMacrosConf ?? "";
    this.context = options?.context ?? (this.rawMacrosConf ? { macros: parseMacrosConf(this.rawMacrosConf) } : {});
    this.title = options?.title ?? "SPL Workbench";
    this.canvasHeight = options?.canvasHeight ?? (this.mode === "compact" ? 260 : 360);
    this.onChange = options?.onChange;

    if (options?.shadow !== false && typeof host.attachShadow === "function") {
      const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open", delegatesFocus: true });
      const sheet = getSharedStyleSheet();
      if (sheet && "adoptedStyleSheets" in shadow) {
        shadow.adoptedStyleSheets = [sheet];
      } else if (!shadow.querySelector("style[data-spl-wb]")) {
        const st = document.createElement("style");
        st.dataset.splWb = "1";
        st.textContent = WORKBENCH_CSS;
        shadow.appendChild(st);
      }
      this.root = shadow;
    } else {
      this.root = host;
    }

    this.lastResult = validate(this.spl, { strict: this.strict, context: this.context });
    this.renderShell();
    this.updateAnalysis(false);
    this.fit();
  }

  setSpl(spl: string): void {
    this.spl = spl;
    const editor = this.root.querySelector<HTMLTextAreaElement>('[data-role="spl-input"]');
    if (editor && editor.value !== spl) editor.value = spl;
    this.focusedField = null;
    this.updateAnalysis(true);
    this.fit();
  }

  setContext(context: ProjectContext, rawMacrosConf?: string): void {
    this.context = context;
    if (rawMacrosConf !== undefined) this.rawMacrosConf = rawMacrosConf;
    this.updateAnalysis(true);
  }

  setMode(mode: WorkbenchMode): void {
    this.mode = mode;
    this.renderShell();
    this.updateAnalysis(false);
    this.fit();
  }

  focusField(fieldName: string | null): void {
    this.focusedField = fieldName;
    this.applyFocusHighlight();
  }

  getAnalysis(): ValidationResult {
    return this.lastResult;
  }

  exportSvg(): string {
    return this.lastSvg;
  }

  fit(): void {
    const vp = this.root.querySelector<HTMLElement>('[data-role="viewport"]');
    if (!vp) return;
    const vw = vp.clientWidth || 720;
    const vh = vp.clientHeight || this.canvasHeight;
    const sx = (vw - 24) / Math.max(1, this.lastSvgW);
    const sy = (vh - 24) / Math.max(1, this.lastSvgH);
    this.zoom = Math.max(0.35, Math.min(1.15, Math.min(sx, sy)));
    this.panX = Math.max(12, (vw - this.lastSvgW * this.zoom) / 2);
    this.panY = Math.max(12, (vh - this.lastSvgH * this.zoom) / 2);
    this.applyTransform();
  }

  destroy(): void {
    this.destroyed = true;
    const shell = this.root.querySelector(".wb-shell");
    shell?.remove();
  }

  private renderShell(): void {
    const existing = this.root.querySelector(".wb-shell");
    existing?.remove();

    const showEditor = this.mode !== "visualizer";
    const tabs: Array<{ id: WorkbenchTab; label: string }> =
      this.mode === "visualizer"
        ? [
            { id: "lineage", label: "Pipeline & Lineage" },
            { id: "macros", label: "Macros" },
            { id: "diagnostics", label: "Diagnostics" },
          ]
        : [
            { id: "lineage", label: "Lineage" },
            { id: "diagnostics", label: "Diagnostics & Fix" },
            { id: "macros", label: "Macros" },
            { id: "context", label: "Context" },
          ];

    if (!tabs.some((t) => t.id === this.activeTab)) this.activeTab = "lineage";

    const shell = document.createElement("section");
    shell.className = "wb-shell";
    shell.dataset.mode = this.mode;
    shell.style.setProperty("--spl-canvas-height", `${this.canvasHeight}px`);
    shell.setAttribute("aria-label", this.title);

    shell.innerHTML =
      `<header class="wb-header">` +
      `<div class="wb-brand"><h2 class="wb-title">${escHtml(this.title)}</h2><span class="wb-status-pill" data-role="status" data-state="valid">Valid</span></div>` +
      `<div class="wb-controls">` +
      `<div class="wb-tabs" role="tablist" aria-label="Workbench views">` +
      tabs
        .map(
          (t) =>
            `<button type="button" class="wb-tab" role="tab" data-tab="${t.id}" aria-selected="${t.id === this.activeTab}">${t.label}</button>`,
        )
        .join("") +
      `</div>` +
      `<button type="button" class="wb-btn" data-action="toggle-strict" aria-pressed="${this.strict}">Strict</button>` +
      `</div>` +
      `</header>` +
      (showEditor
        ? `<div class="wb-editor-wrap">` +
          `<div class="wb-editor-bar"><span class="wb-label">SPL Query</span><span class="wb-pos" data-role="stage-meta">0 stages</span></div>` +
          `<textarea class="wb-textarea" data-role="spl-input" spellcheck="false" aria-label="SPL query input" placeholder="index=web | eval duration_s=round(duration_ms/1000,2) | stats avg(duration_s) BY host">${escHtml(this.spl)}</textarea>` +
          `</div>`
        : "") +
      `<div class="wb-body">` +
      `<div class="wb-panel" data-panel="lineage" ${this.activeTab === "lineage" ? "" : "hidden"}>` +
      `<div class="wb-canvas-bar">` +
      `<div class="wb-legend">` +
      `<span><i class="wb-dot" style="background:#3e63dd"></i>Generating</span>` +
      `<span><i class="wb-dot" style="background:#0f766e"></i>Streaming</span>` +
      `<span><i class="wb-dot" style="background:#b45309"></i>Transforming (drops)</span>` +
      `<span><i class="wb-dot" style="background:#6d28d9"></i>Orchestrating</span>` +
      `</div>` +
      `<div class="wb-controls">` +
      `<button type="button" class="wb-btn" data-action="zoom-out" aria-label="Zoom out">−</button>` +
      `<button type="button" class="wb-btn" data-action="fit">Fit</button>` +
      `<button type="button" class="wb-btn" data-action="zoom-in" aria-label="Zoom in">+</button>` +
      `<button type="button" class="wb-btn" data-action="export-svg">Export SVG</button>` +
      `</div>` +
      `</div>` +
      `<div class="wb-canvas-viewport" data-role="viewport"><div class="wb-canvas-stage" data-role="stage"></div></div>` +
      `<div class="wb-provenance" data-role="provenance"></div>` +
      `</div>` +
      `<div class="wb-panel" data-panel="diagnostics" ${this.activeTab === "diagnostics" ? "" : "hidden"}></div>` +
      `<div class="wb-panel" data-panel="macros" ${this.activeTab === "macros" ? "" : "hidden"}></div>` +
      `<div class="wb-panel" data-panel="context" ${this.activeTab === "context" ? "" : "hidden"}></div>` +
      `</div>`;

    this.root.appendChild(shell);
    this.wireShellEvents(shell);
  }

  private wireShellEvents(shell: HTMLElement): void {
    // Tab switching + keyboard Left/Right navigation
    const tabButtons = Array.from(shell.querySelectorAll<HTMLButtonElement>(".wb-tab"));
    const switchTab = (tab: WorkbenchTab) => {
      this.activeTab = tab;
      tabButtons.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
      shell.querySelectorAll<HTMLElement>("[data-panel]").forEach((p) => {
        p.hidden = p.dataset.panel !== tab;
      });
      if (tab === "lineage") this.fit();
    };
    tabButtons.forEach((btn, idx) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab as WorkbenchTab));
      btn.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          const next = tabButtons[(idx + (e.key === "ArrowRight" ? 1 : -1) + tabButtons.length) % tabButtons.length]!;
          next.focus();
          switchTab(next.dataset.tab as WorkbenchTab);
        }
      });
    });

    // Strict mode toggle
    const strictBtn = shell.querySelector<HTMLButtonElement>('[data-action="toggle-strict"]');
    strictBtn?.addEventListener("click", () => {
      this.strict = !this.strict;
      strictBtn.setAttribute("aria-pressed", String(this.strict));
      this.updateAnalysis(true);
    });

    // Live debounced SPL editor
    const editor = shell.querySelector<HTMLTextAreaElement>('[data-role="spl-input"]');
    let timer: number | undefined;
    editor?.addEventListener("input", () => {
      this.spl = editor.value;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        this.focusedField = null;
        this.updateAnalysis(true);
      }, 120);
    });

    // Pan & zoom controls on SVG viewport
    const vp = shell.querySelector<HTMLElement>('[data-role="viewport"]');
    if (vp) {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      vp.addEventListener("pointerdown", (e) => {
        if ((e.target as Element)?.closest(".spl-node")) return;
        dragging = true;
        startX = e.clientX - this.panX;
        startY = e.clientY - this.panY;
        vp.setPointerCapture(e.pointerId);
      });
      vp.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        this.panX = e.clientX - startX;
        this.panY = e.clientY - startY;
        this.applyTransform();
      });
      vp.addEventListener("pointerup", () => {
        dragging = false;
      });
      vp.addEventListener(
        "wheel",
        (e) => {
          if (!e.ctrlKey && !e.metaKey) return;
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.12 : 0.89;
          this.zoom = Math.max(0.3, Math.min(2.2, this.zoom * factor));
          this.applyTransform();
        },
        { passive: false },
      );
      vp.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && this.focusedField) {
          this.focusField(null);
        }
      });
    }

    shell.querySelector('[data-action="fit"]')?.addEventListener("click", () => this.fit());
    shell.querySelector('[data-action="zoom-in"]')?.addEventListener("click", () => {
      this.zoom = Math.min(2.2, this.zoom * 1.18);
      this.applyTransform();
    });
    shell.querySelector('[data-action="zoom-out"]')?.addEventListener("click", () => {
      this.zoom = Math.max(0.3, this.zoom / 1.18);
      this.applyTransform();
    });
    shell.querySelector('[data-action="export-svg"]')?.addEventListener("click", () => {
      if (!this.lastSvg || typeof Blob === "undefined") return;
      const blob = new Blob([this.lastSvg], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "spl-lineage.svg";
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  private applyTransform(): void {
    const stage = this.root.querySelector<HTMLElement>('[data-role="stage"]');
    if (stage) {
      stage.style.transform = `translate(${this.panX.toFixed(1)}px, ${this.panY.toFixed(1)}px) scale(${this.zoom.toFixed(3)})`;
    }
  }

  private updateAnalysis(notify: boolean): void {
    if (this.destroyed) return;
    const res = validate(this.spl, { strict: this.strict, context: this.context });
    this.lastResult = res;

    // Header status pill
    const pill = this.root.querySelector<HTMLElement>('[data-role="status"]');
    if (pill) {
      if (!res.is_valid) {
        pill.dataset.state = "invalid";
        pill.textContent = `${res.errors.length} error${res.errors.length === 1 ? "" : "s"} · ${res.warnings.length} warn`;
      } else if (res.warnings.length) {
        pill.dataset.state = "warn";
        pill.textContent = `Valid · ${res.warnings.length} warn`;
      } else {
        pill.dataset.state = "valid";
        pill.textContent = "Valid";
      }
    }

    const stageMeta = this.root.querySelector<HTMLElement>('[data-role="stage-meta"]');
    if (stageMeta) {
      const sCount = res.lineage?.stages.length ?? 0;
      const fCount = res.lineage?.finalFields.length ?? 0;
      const mCount = res.macroExpansion?.expansions.length ?? 0;
      stageMeta.textContent = `${sCount} stage${sCount === 1 ? "" : "s"} · ${fCount} output field${fCount === 1 ? "" : "s"}${mCount ? ` · ${mCount} macro${mCount === 1 ? "" : "s"}` : ""}`;
    }

    // 1. Render SVG diagram
    const stageEl = this.root.querySelector<HTMLElement>('[data-role="stage"]');
    if (stageEl) {
      const rendered = res.lineage
        ? renderLineageSvg(res.lineage)
        : {
            svg: `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="120" viewBox="0 0 440 120"><text x="220" y="64" text-anchor="middle" fill="#b91c1c" font-family="-apple-system,sans-serif" font-size="13">${escHtml(res.errors[0]?.message ?? "Enter an SPL query to visualize")}</text></svg>`,
            width: 440,
            height: 120,
            lineage: null,
          };
      this.lastSvg = rendered.svg;
      this.lastSvgW = rendered.width;
      this.lastSvgH = rendered.height;
      stageEl.innerHTML = rendered.svg;

      stageEl.querySelectorAll<SVGElement>(".spl-node").forEach((nodeEl) => {
        const field = nodeEl.dataset.field ?? null;
        const activate = () => this.focusField(this.focusedField === field ? null : field);
        nodeEl.addEventListener("click", (e) => {
          e.stopPropagation();
          activate();
        });
        nodeEl.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            activate();
          }
        });
      });
    }

    this.renderProvenance();
    this.applyFocusHighlight();

    // 2. Render Diagnostics + AutoFix panel
    const diagEl = this.root.querySelector<HTMLElement>('[data-panel="diagnostics"]');
    if (diagEl) {
      renderDiagnosticsPanel(diagEl, this.spl, res, (fixedSpl) => this.setSpl(fixedSpl));
    }

    // 3. Render Macro Side-by-Side panel
    const macEl = this.root.querySelector<HTMLElement>('[data-panel="macros"]');
    if (macEl) {
      renderMacroDiffPanel(macEl, res.macroExpansion);
    }

    // 4. Render Local Context panel
    const ctxEl = this.root.querySelector<HTMLElement>('[data-panel="context"]');
    if (ctxEl) {
      renderContextPanel(ctxEl, this.context, this.rawMacrosConf, (nextCtx, nextRaw) => {
        this.setContext(nextCtx, nextRaw);
      });
    }

    if (notify && this.onChange) this.onChange(this.spl, res);
  }

  private renderProvenance(): void {
    const bar = this.root.querySelector<HTMLElement>('[data-role="provenance"]');
    if (bar) renderProvenanceBar(bar, this.lastResult.lineage, this.focusedField, (f) => this.focusField(f));
  }

  private applyFocusHighlight(): void {
    const vp = this.root.querySelector<HTMLElement>('[data-role="viewport"]');
    const lineage = this.lastResult.lineage;
    if (!vp) return;

    this.renderProvenance();

    if (!this.focusedField || !lineage) {
      vp.classList.remove("has-focus");
      vp.querySelectorAll(".is-focused").forEach((el) => el.classList.remove("is-focused"));
      return;
    }

    const seedIds = lineage.nodes.filter((n) => n.field === this.focusedField).map((n) => n.id);
    const { nodes, edges } = computeConnectedGraph(lineage, seedIds);

    vp.classList.add("has-focus");
    vp.querySelectorAll<SVGElement>(".spl-node").forEach((el) => {
      const id = el.dataset.nodeId ?? "";
      const f = el.dataset.field ?? "";
      el.classList.toggle("is-focused", nodes.has(id) || f === this.focusedField);
    });
    vp.querySelectorAll<SVGElement>(".spl-edge").forEach((el) => {
      const id = el.dataset.edgeId ?? "";
      el.classList.toggle("is-focused", edges.has(id));
    });
  }
}
