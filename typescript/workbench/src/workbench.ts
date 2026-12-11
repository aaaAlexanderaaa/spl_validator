// Role: Editor-First SPL Studio controller unifying CodeMirror 6 editing, inline lint/hover/macros, companion lineage/filter canvas, and slide-over drawers.
import { applyFixes, validate, parseMacrosConf, mergeProjectContexts, remapExpandedOffset } from "@spl-validator/core";
import type { Locale, Position, ProjectContext, ValidationResult } from "@spl-validator/core";
import { renderFilterTreePanel } from "./filterTreeView.js";
import { renderDiagnosticsPanel } from "./diagnosticsView.js";
import { emptyPersistedState, loadPersistedState, persistedToConfBundle, savePersistedState } from "./storage.js";
import type { PersistedWorkbenchState } from "./storage.js";
import { attachWorkbenchRoot, buildStudioShell, downloadSvgFile } from "./studioShell.js";
import {
  applyCanvasFocusHighlight,
  mountStudioEditor,
  renderStudioDrawer,
  renderStudioSpatialCanvas,
  updateStudioChrome,
} from "./studioDrawers.js";
import type { SpatialCanvasHandle } from "./topologyCanvas.js";
import { renderVerticalTopologySvg } from "./topologySvgExport.js";
import type { SplCodeEditor } from "./splEditor.js";
import type { ReferenceLookup } from "./splEditorFeatures.js";
import type { ReferenceDemoCase } from "./generated/referenceData.js";

export type WorkbenchMode = "workbench" | "visualizer" | "compact";
export type WorkbenchTab = "lineage" | "filters" | "diagnostics" | "macros" | "context" | "conf" | "reference";
export type ReferenceRendererFn = (
  container: HTMLElement,
  options: { locale: Locale; activeCommands: ReadonlySet<string>; initialSubTab?: "demos" | "commands" | "functions" | "grammar"; onLoadDemo: (demo: ReferenceDemoCase) => void; onInsertSnippet?: (snippet: string) => void },
) => void;

let globalReferenceRenderer: ReferenceRendererFn | null = null;
let globalReferenceLookup: ReferenceLookup | null = null;
let globalDemos: readonly ReferenceDemoCase[] = [];

export function registerReferenceRenderer(fn: ReferenceRendererFn): void {
  globalReferenceRenderer = fn;
}
export function registerReferenceAssets(assets: { renderer: ReferenceRendererFn; lookup: ReferenceLookup; demos: readonly ReferenceDemoCase[] }): void {
  globalReferenceRenderer = assets.renderer;
  globalReferenceLookup = assets.lookup;
  globalDemos = assets.demos;
}

export interface SplWorkbenchOptions {
  spl?: string;
  mode?: WorkbenchMode;
  initialTab?: WorkbenchTab;
  locale?: Locale;
  strict?: boolean;
  context?: ProjectContext;
  rawMacrosConf?: string;
  title?: string;
  canvasHeight?: number;
  studioHeight?: string;
  shadow?: boolean;
  persistKey?: string | false;
  referenceRenderer?: ReferenceRendererFn;
  demos?: readonly ReferenceDemoCase[];
  onChange?: (spl: string, result: ValidationResult) => void;
}

export class SplWorkbench {
  private root: ShadowRoot | HTMLElement;
  private spl: string;
  private mode: WorkbenchMode;
  private locale: Locale;
  private strict: boolean;
  private baseContext: ProjectContext;
  private rawMacrosConf: string;
  private persisted: PersistedWorkbenchState;
  private persistKey: string | false;
  private customTitle?: string;
  private canvasHeight: number;
  private studioHeight?: string;
  private referenceRenderer: ReferenceRendererFn | null;
  private demos: readonly ReferenceDemoCase[];
  private onChange?: (spl: string, result: ValidationResult) => void;

  private editor: SplCodeEditor | null = null;
  private canvasHandle: SpatialCanvasHandle | null = null;
  private lastResult: ValidationResult;
  private zoomLevel = 1;
  private ui = {
    focusedField: null as string | null,
    highlightedStage: null as number | null,
    selectedFilterStage: null as number | null,
    foldAdjacent: true,
    compactLogicalView: false,
    showCanvas: true,
    showFilterSheet: false,
    showMacroExpanded: false,
    showTray: false,
    activeDrawer: null as "env" | "ref" | null,
    envSubTab: "fields" as "fields" | "conf",
  };
  private expandedGroups = new Set<string>();
  private keydownHandler: ((e: KeyboardEvent) => void) | null = null;
  private destroyed = false;

  static create(target: string | HTMLElement, options?: SplWorkbenchOptions): SplWorkbench {
    const el = typeof target === "string" ? document.querySelector<HTMLElement>(target) : target;
    if (!el) throw new Error(`SplWorkbench mount target not found: ${String(target)}`);
    return new SplWorkbench(el, options);
  }

  constructor(host: HTMLElement, options?: SplWorkbenchOptions) {
    this.spl = options?.spl ?? "";
    this.mode = options?.mode ?? "workbench";
    this.locale = options?.locale ?? "zh-CN";
    this.strict = options?.strict ?? true;
    this.rawMacrosConf = options?.rawMacrosConf ?? "";
    this.baseContext = options?.context ?? (this.rawMacrosConf ? { macros: parseMacrosConf(this.rawMacrosConf) } : {});
    this.persistKey =
      options?.persistKey === false
        ? false
        : options?.persistKey ?? (this.mode === "workbench" ? "spl_validator_workbench_env_v2" : false);
    this.persisted = this.persistKey ? loadPersistedState(this.persistKey) : emptyPersistedState();
    this.customTitle = options?.title;
    this.canvasHeight = options?.canvasHeight ?? (this.mode === "compact" ? 260 : 520);
    this.studioHeight = options?.studioHeight;
    this.referenceRenderer = options?.referenceRenderer ?? globalReferenceRenderer;
    this.demos = options?.demos ?? globalDemos;
    this.onChange = options?.onChange;

    this.root = attachWorkbenchRoot(host, options?.shadow !== false);
    this.lastResult = this.runValidate();
    this.renderShell();
    this.updateAnalysis(false);
    this.scheduleFit();
    if (typeof window !== "undefined") {
      this.keydownHandler = (e: KeyboardEvent) => { if (e.key === "Escape") this.handleEscape(); };
      window.addEventListener("keydown", this.keydownHandler);
    }
  }

  private handleEscape(): void {
    if (this.ui.activeDrawer) { this.ui.activeDrawer = null; this.renderDrawer(); }
    else if (this.ui.showFilterSheet) { this.ui.showFilterSheet = false; this.syncFilterSheet(); }
    else if (this.ui.focusedField) this.focusField(null);
  }

  private scheduleFit(): void {
    this.fit();
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => !this.destroyed && this.canvasHandle?.redrawEdges());
  }

  private buildEffectiveContext(): ProjectContext {
    const confBundle = persistedToConfBundle(this.persisted, this.rawMacrosConf);
    const persistedCtx: ProjectContext = {
      confLayers: confBundle,
      ...(this.persisted.indexCatalog.length ? { indexCatalog: this.persisted.indexCatalog } : {}),
      ...(Object.keys(this.persisted.lookups).length ? { lookups: this.persisted.lookups } : {}),
    };
    return mergeProjectContexts(this.baseContext, persistedCtx);
  }

  private runValidate(): ValidationResult {
    return validate(this.spl, { strict: this.strict, context: this.buildEffectiveContext() });
  }

  setSpl(spl: string): void {
    this.spl = spl;
    this.ui.showMacroExpanded = false;
    this.ui.focusedField = null;
    this.ui.highlightedStage = null;
    this.ui.selectedFilterStage = null;
    this.expandedGroups.clear();
    if (this.editor) {
      this.editor.setReadOnly(false);
      this.editor.setValue(spl);
    }
    this.syncMacroViewTabs();
    this.updateAnalysis(true);
    const vp = this.root.querySelector<HTMLElement>('[data-role="viewport"]');
    if (vp) { vp.scrollTop = 0; vp.scrollLeft = 0; }
    this.scheduleFit();
  }

  loadDemo(demo: ReferenceDemoCase): void {
    this.rawMacrosConf = demo.macrosConf || "";
    this.baseContext = {
      ...(demo.macrosConf ? { macros: parseMacrosConf(demo.macrosConf, "demo:macros.conf") } : {}),
      ...(demo.indexCatalog?.length ? { indexCatalog: demo.indexCatalog } : {}),
    };
    this.ui.activeDrawer = null;
    this.ui.showFilterSheet = false;
    this.renderDrawer();
    this.syncFilterSheet();
    this.setSpl(demo.spl);
  }

  setContext(context: ProjectContext, rawMacrosConf?: string): void {
    this.baseContext = context;
    if (rawMacrosConf !== undefined) this.rawMacrosConf = rawMacrosConf;
    this.updateAnalysis(true);
  }
  setMode(mode: WorkbenchMode): void { this.mode = mode; this.renderShell(); this.updateAnalysis(false); this.scheduleFit(); }
  setLocale(locale: Locale): void { this.locale = locale; this.renderShell(); this.updateAnalysis(false); this.scheduleFit(); }
  focusField(fieldName: string | null): void { this.ui.focusedField = fieldName; this.applyFocusHighlight(); }
  getAnalysis(): ValidationResult { return this.lastResult; }
  exportSvg(): string {
    return renderVerticalTopologySvg(this.lastResult, {
      locale: this.locale,
      foldAdjacent: this.ui.foldAdjacent,
      expandedGroupIds: this.expandedGroups,
    }).svg;
  }

  fit(): void {
    this.zoomLevel = 1;
    this.applyTransform();
  }

  destroy(): void {
    this.destroyed = true;
    if (typeof window !== "undefined" && this.keydownHandler) {
      window.removeEventListener("keydown", this.keydownHandler);
      this.keydownHandler = null;
    }
    this.canvasHandle?.destroy();
    this.canvasHandle = null;
    this.editor?.destroy();
    this.editor = null;
    this.root.querySelector(".wb-shell")?.remove();
  }

  private renderShell(): void {
    this.editor?.destroy();
    this.editor = null;
    this.root.querySelector(".wb-shell")?.remove();
    const shell = buildStudioShell(
      {
        title: this.customTitle ?? "SPL Studio",
        mode: this.mode,
        locale: this.locale,
        strict: this.strict,
        foldAdjacent: this.ui.foldAdjacent,
        compactLogicalView: this.ui.compactLogicalView,
        showCanvas: this.ui.showCanvas,
        studioHeight: this.studioHeight,
        canvasHeight: this.canvasHeight,
        demos: this.demos,
        hasReference: Boolean(this.referenceRenderer),
      },
      {
        onSelectDemo: (d) => this.loadDemo(d),
        onToggleLocale: () => this.setLocale(this.locale === "zh-CN" ? "en" : "zh-CN"),
        onToggleStrict: () => {
          this.strict = !this.strict;
          this.root.querySelector('[data-action="toggle-strict"]')?.setAttribute("aria-pressed", String(this.strict));
          this.updateAnalysis(true);
        },
        onToggleCanvas: () => {
          this.ui.showCanvas = !this.ui.showCanvas;
          this.root.querySelector('[data-role="split"]')?.classList.toggle("is-canvas-hidden", !this.ui.showCanvas);
          const btn = this.root.querySelector<HTMLButtonElement>('[data-action="toggle-canvas"]');
          if (btn) {
            btn.setAttribute("aria-pressed", String(this.ui.showCanvas));
            btn.textContent = this.locale === "zh-CN" ? (this.ui.showCanvas ? "隐藏画布" : "显示画布") : this.ui.showCanvas ? "Hide Graph" : "Show Graph";
          }
          if (this.ui.showCanvas) this.fit();
        },
        onToggleTray: () => {
          this.ui.showTray = !this.ui.showTray;
          this.syncTrayVisibility();
        },
        onToggleMacroPreview: (expanded) => {
          this.ui.showMacroExpanded = expanded;
          this.syncMacroViewTabs();
          if (this.editor) {
            this.editor.setReadOnly(expanded);
            this.editor.setValue(expanded ? this.lastResult.macroExpansion?.expandedSpl ?? this.spl : this.spl);
            if (!expanded) this.editor.refreshLint();
          }
        },
        onOpenDrawer: (d) => {
          this.ui.activeDrawer = d;
          this.renderDrawer();
        },
        onToggleFold: () => {
          this.ui.foldAdjacent = !this.ui.foldAdjacent;
          this.root.querySelector('[data-action="toggle-fold"]')?.setAttribute("aria-pressed", String(this.ui.foldAdjacent));
          this.renderSvgDiagram();
        },
        onToggleCompact: () => {},
        onToggleFilterSheet: (open) => {
          if (open) this.ui.selectedFilterStage = null;
          this.ui.showFilterSheet = open;
          this.syncFilterSheet();
          if (open) this.renderFilterPanel();
        },
        onPanDelta: () => {},
        onZoomFactor: (factor) => { this.zoomLevel = Math.max(0.75, Math.min(1.4, this.zoomLevel * factor)); this.applyTransform(); },
        onFit: () => this.fit(),
        onExportSvg: () => downloadSvgFile(this.exportSvg()),
        onApplyAllFixes: () => { const fixes = this.lastResult.fixes ?? []; if (fixes.length) this.setSpl(applyFixes(this.spl, fixes).fixedSpl); },
        onEscape: () => this.handleEscape(),
      },
    );

    this.root.appendChild(shell);
    this.editor = mountStudioEditor({
      shell,
      root: this.root,
      initialValue: this.spl,
      getLocale: () => this.locale,
      getResult: () => this.lastResult,
      getMacros: () => this.buildEffectiveContext().macros ?? {},
      getIndexCatalog: () => this.buildEffectiveContext().indexCatalog ?? [],
      getReferenceLookup: () => globalReferenceLookup,
      onApplyFixedSpl: (fixed) => this.setSpl(fixed),
      onOpenConfMacros: () => {
        this.ui.envSubTab = "conf";
        this.ui.activeDrawer = "env";
        this.renderDrawer();
      },
      onChange: (nextSpl) => {
        if (this.ui.showMacroExpanded) return;
        this.spl = nextSpl;
        this.ui.focusedField = null;
        this.updateAnalysis(true);
      },
      onCursorLine: (lineNum) => this.syncCursorToStage(lineNum),
    });
  }

  private syncCursorToStage(lineNum: number): void {
    const rows = this.canvasHandle?.graph.rows;
    if (!rows?.length) return;
    const hit = rows.find((r) => lineNum === r.origLine) ??
      rows.find((r) => {
        const cmd = this.lastResult.ast?.commands[r.primaryStageIndex];
        return cmd && lineNum >= cmd.start.line && lineNum <= cmd.end.line;
      });
    const idx = hit ? hit.primaryStageIndex : -1;
    if (idx !== -1 && idx !== this.ui.highlightedStage) {
      this.ui.highlightedStage = idx;
      this.canvasHandle?.updateHighlightStage(idx);
    }
  }

  private syncMacroViewTabs(): void {
    const wrap = this.root.querySelector<HTMLElement>('[data-role="macro-switch"]');
    if (!wrap) return;
    wrap.hidden = !this.lastResult.macroExpansion?.didExpand;
    wrap.querySelector('[data-mac-view="orig"]')?.setAttribute("aria-selected", String(!this.ui.showMacroExpanded));
    wrap.querySelector('[data-mac-view="exp"]')?.setAttribute("aria-selected", String(this.ui.showMacroExpanded));
  }

  private syncTrayVisibility(): void {
    const tray = this.root.querySelector<HTMLElement>('[data-role="diag-tray"]');
    const btn = this.root.querySelector<HTMLButtonElement>('[data-action="toggle-tray"]');
    const qf = this.root.querySelector<HTMLButtonElement>('[data-action="quick-fix"]');
    if (tray) tray.hidden = !this.ui.showTray;
    if (qf) qf.hidden = this.ui.showTray || !(this.lastResult.fixes?.length ?? 0);
    if (btn) btn.textContent = this.locale === "zh-CN" ? (this.ui.showTray ? "收起问题 ▾" : "问题面板 ▴") : this.ui.showTray ? "Hide ▾" : "Problems ▴";
  }

  private syncFilterSheet(): void {
    const sheet = this.root.querySelector<HTMLElement>('[data-role="filter-sheet"]');
    if (sheet) sheet.hidden = !this.ui.showFilterSheet;
  }

  private applyTransform(): void {
    const stage = this.root.querySelector<HTMLElement>('[data-role="stage"]');
    if (stage) {
      stage.style.transform = this.zoomLevel === 1 ? "" : `scale(${this.zoomLevel.toFixed(3)})`;
    }
    const label = this.root.querySelector<HTMLElement>('[data-role="zoom-label"]');
    if (label) label.textContent = `${Math.round(this.zoomLevel * 100)}%`;
    this.canvasHandle?.redrawEdges();
  }

  private highlightTarget(start: Position, end: Position, stageIndex: number): void {
    this.ui.highlightedStage = stageIndex >= 0 ? stageIndex : null;
    if (this.ui.showMacroExpanded) {
      this.ui.showMacroExpanded = false;
      this.syncMacroViewTabs();
      this.editor?.setReadOnly(false);
      this.editor?.setValue(this.spl);
    }
    if (start.offset >= 0) this.editor?.selectSpan(start.offset, end.offset);
    this.canvasHandle?.updateHighlightStage(this.ui.highlightedStage);
  }

  private renderSvgDiagram(): void {
    this.canvasHandle?.destroy();
    this.canvasHandle = renderStudioSpatialCanvas({
      root: this.root,
      result: this.lastResult,
      locale: this.locale,
      foldAdjacent: this.ui.foldAdjacent,
      expandedGroups: this.expandedGroups,
      highlightedStage: this.ui.highlightedStage,
      focusedField: this.ui.focusedField,
      onSelectSpan: (s, e, idx) => {
        this.ui.highlightedStage = idx;
        if (this.ui.showMacroExpanded) { this.ui.showMacroExpanded = false; this.syncMacroViewTabs(); this.editor?.setReadOnly(false); this.editor?.setValue(this.spl); }
        this.editor?.selectSpan(s, e);
        this.canvasHandle?.updateHighlightStage(idx);
      },
      onToggleField: (field) => this.focusField(field),
      onToggleFoldGroup: (gid) => {
        if (this.expandedGroups.has(gid)) this.expandedGroups.delete(gid);
        else this.expandedGroups.add(gid);
        this.renderSvgDiagram();
      },
      onOpenDiagStage: (idx) => {
        this.ui.highlightedStage = idx;
        this.ui.showTray = true;
        this.syncTrayVisibility();
        const cmd = this.lastResult.ast?.commands[idx];
        if (cmd) {
          const exp = this.lastResult.macroExpansion;
          const s = exp?.didExpand ? remapExpandedOffset(exp.spanMap, exp.originalSpl, cmd.start.offset, false).offset : cmd.start.offset;
          const e = exp?.didExpand ? remapExpandedOffset(exp.spanMap, exp.originalSpl, cmd.end.offset, true).offset : cmd.end.offset;
          this.editor?.selectSpan(s, e);
        }
        this.canvasHandle?.updateHighlightStage(idx);
      },
      onOpenFilterStage: (idx) => {
        this.ui.selectedFilterStage = idx < 0 ? null : idx;
        this.ui.highlightedStage = idx < 0 ? null : idx;
        this.ui.showFilterSheet = true;
        this.syncFilterSheet();
        this.renderFilterPanel();
      },
    });
    this.applyFocusHighlight();
  }

  private renderFilterPanel(): void {
    const el = this.root.querySelector<HTMLElement>('[data-role="filter-body"]');
    if (!el) return;
    renderFilterTreePanel(el, this.lastResult.filterStages, {
      locale: this.locale,
      selectedStageIndex: this.ui.selectedFilterStage,
      onSelectStage: (idx) => {
        this.ui.selectedFilterStage = idx;
        this.ui.highlightedStage = idx;
        this.renderFilterPanel();
        this.renderSvgDiagram();
      },
      onSelectSpan: (s, e, stageIdx) => this.highlightTarget(s, e, stageIdx),
    });
  }

  private renderDrawer(): void {
    renderStudioDrawer({
      root: this.root, locale: this.locale, activeDrawer: this.ui.activeDrawer, envSubTab: this.ui.envSubTab,
      persisted: this.persisted, rawMacrosConf: this.rawMacrosConf, lastResult: this.lastResult, referenceRenderer: this.referenceRenderer,
      onSwitchEnvTab: (tab) => { this.ui.envSubTab = tab; this.renderDrawer(); },
      onUpdatePersisted: (next) => this.updatePersisted(next),
      onLoadDemo: (demo) => this.loadDemo(demo),
      onInsertSnippet: (snip) => {
        if (this.ui.showMacroExpanded) { this.ui.showMacroExpanded = false; this.syncMacroViewTabs(); this.editor?.setReadOnly(false); this.editor?.setValue(this.spl); }
        this.ui.activeDrawer = null; this.renderDrawer(); this.editor?.insertSnippet(snip);
      },
    });
  }

  private updatePersisted(next: PersistedWorkbenchState): void {
    this.persisted = next;
    if (this.persistKey) savePersistedState(next, this.persistKey);
    this.updateAnalysis(true);
    if (this.ui.activeDrawer === "env") this.renderDrawer();
  }

  private updateAnalysis(notify: boolean): void {
    if (this.destroyed) return;
    const res = this.runValidate();
    this.lastResult = res;
    updateStudioChrome(this.root, res, this.locale, () => { this.ui.showTray = !this.ui.showTray; this.syncTrayVisibility(); });
    this.syncMacroViewTabs();
    this.syncTrayVisibility();
    if (!this.ui.showMacroExpanded) this.editor?.refreshLint();
    this.renderSvgDiagram();
    if (this.ui.showFilterSheet) this.renderFilterPanel();
    const trayEl = this.root.querySelector<HTMLElement>('[data-role="diag-tray"]');
    if (trayEl) {
      renderDiagnosticsPanel(trayEl, this.spl, res, { locale: this.locale, onApplyFix: (fixed) => this.setSpl(fixed), onSelectTarget: (t) => this.highlightTarget(t.start, t.end, t.stageIndex) });
    }
    if (notify && this.onChange) this.onChange(this.spl, res);
  }

  private applyFocusHighlight(): void {
    applyCanvasFocusHighlight(this.root, this.lastResult.lineage, this.ui.focusedField, this.locale, (f) => this.focusField(f), this.canvasHandle, this.canvasHandle?.graph.lineageIndex);
  }
}
