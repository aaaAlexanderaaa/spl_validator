// Role: Render on-demand slide-over drawers (Environment/Conf & Classic SPL reference · archived 10.0 links) and update the Editor-First bottom status strip.
import { isPerformanceCard } from "./stageEvidence.js";
import type { FieldLineageGraph, IndexSchemaRecord, Locale, MacroDefinition, ValidationResult } from "@spl-validator/core";
import { renderContextPanel } from "./contextView.js";
import { renderConfPanel } from "./confView.js";
import { renderProvenanceBar } from "./provenanceView.js";
import { getStrings } from "./i18n.js";
import { SplCodeEditor } from "./splEditor.js";
import type { ReferenceLookup } from "./splEditorFeatures.js";
import type { PersistedWorkbenchState } from "./storage.js";
import type { ReferenceRendererFn } from "./workbench.js";
import type { ReferenceDemoCase } from "./generated/referenceData.js";
import { mountSpatialTopologyCanvas } from "./topologyCanvas.js";
import type { SpatialCanvasHandle } from "./topologyCanvas.js";
import type { FieldLineageIndex } from "./topologyLineage.js";

export interface DrawerRenderContext {
  root: ShadowRoot | HTMLElement;
  locale: Locale;
  activeDrawer: "env" | "ref" | null;
  envSubTab: "fields" | "conf";
  persisted: PersistedWorkbenchState;
  rawMacrosConf: string;
  lastResult: ValidationResult;
  referenceRenderer: ReferenceRendererFn | null;
  onSwitchEnvTab: (tab: "fields" | "conf") => void;
  onUpdatePersisted: (next: PersistedWorkbenchState) => void;
  onLoadDemo: (demo: ReferenceDemoCase) => void;
  onInsertSnippet?: (snippet: string) => void;
}

export function renderStudioDrawer(ctx: DrawerRenderContext): void {
  const backdrop = ctx.root.querySelector<HTMLElement>('[data-role="drawer-backdrop"]');
  const drawerEl = ctx.root.querySelector<HTMLElement>('[data-role="drawer"]');
  const headLeft = ctx.root.querySelector<HTMLElement>('[data-role="drawer-head-left"]');
  const body = ctx.root.querySelector<HTMLElement>('[data-role="drawer-body"]');
  if (!backdrop || !headLeft || !body) return;

  if (!ctx.activeDrawer) {
    backdrop.hidden = true;
    if (drawerEl) drawerEl.dataset.drawer = "";
    return;
  }
  backdrop.hidden = false;
  if (drawerEl) drawerEl.dataset.drawer = ctx.activeDrawer;
  const isZh = ctx.locale === "zh-CN";

  if (ctx.activeDrawer === "env") {
    headLeft.innerHTML =
      `<strong style="font-size:13px">${isZh ? "环境与配置" : "Environment & Conf"}</strong>` +
      `<div class="wb-tabs">` +
      `<button type="button" class="wb-tab" data-env-tab="fields" aria-selected="${ctx.envSubTab === "fields"}">${isZh ? "发现语句与索引字段" : "Index Fields"}</button>` +
      `<button type="button" class="wb-tab" data-env-tab="conf" aria-selected="${ctx.envSubTab === "conf"}">${isZh ? "官方 .conf 覆盖" : "Conf Overrides"}</button>` +
      `</div>`;
    headLeft.querySelectorAll<HTMLButtonElement>("[data-env-tab]").forEach((btn) => {
      btn.addEventListener("click", () => ctx.onSwitchEnvTab(btn.dataset.envTab as "fields" | "conf"));
    });

    if (ctx.envSubTab === "fields") {
      renderContextPanel(body, {
        locale: ctx.locale,
        state: ctx.persisted,
        onUpdateState: ctx.onUpdatePersisted,
      });
    } else {
      renderConfPanel(body, {
        locale: ctx.locale,
        state: ctx.persisted,
        baselineMacrosText: ctx.rawMacrosConf,
        activeOverrides: ctx.lastResult.confOverrides ?? [],
        onUpdateConf: (key, val) => {
          const mapKey = `${key}Local` as keyof PersistedWorkbenchState["confLayers"];
          ctx.onUpdatePersisted({
            ...ctx.persisted,
            confLayers: { ...ctx.persisted.confLayers, [mapKey]: val },
          });
        },
      });
    }
    return;
  }

  if (ctx.activeDrawer === "ref" && ctx.referenceRenderer) {
    headLeft.innerHTML = `<strong style="font-size:13px">${isZh ? "经典 SPL 速查 · 10.0 归档链接" : "Classic SPL reference · archived 10.0 links"}</strong>`;
    const activeCmds = new Set((ctx.lastResult.ast?.commands ?? []).map((c) => c.name.toLowerCase()));
    ctx.referenceRenderer(body, {
      locale: ctx.locale,
      activeCommands: activeCmds,
      initialSubTab: "commands",
      onLoadDemo: ctx.onLoadDemo,
      onInsertSnippet: ctx.onInsertSnippet,
    });
  }
}

export function updateStudioChrome(
  root: ShadowRoot | HTMLElement,
  res: ValidationResult,
  locale: Locale,
  onToggleTray: () => void,
): void {
  const str = getStrings(locale);
  const isZh = locale === "zh-CN";

  const groups = res.diagnostics ?? [];
  const eN = groups.filter(g => g.root.severity === "error").length;
  const oN = groups.filter(g => g.root.severity !== "error" && isPerformanceCard(g)).length;
  const wN = groups.length - eN - oN;
  const pill = root.querySelector<HTMLElement>('[data-role="status"]');
  if (pill) {
    if (!res.is_valid) {
      pill.dataset.state = "invalid";
      pill.textContent = str.statusInvalid(eN, wN + oN);
    } else if (res.incomplete) {
      pill.dataset.state = "warn";
      pill.textContent = isZh ? "待补充管道命令" : "Command pending";
    } else if (wN + oN) {
      pill.dataset.state = "warn";
      pill.textContent = str.statusValidWarn(wN + oN);
    } else {
      pill.dataset.state = "valid";
      pill.textContent = str.statusValid;
    }
  }

  const stageMeta = root.querySelector<HTMLElement>('[data-role="stage-meta"]');
  if (stageMeta) {
    stageMeta.textContent = str.stageMeta(
      res.lineage?.stages.length ?? 0,
      res.lineage?.finalFields.length ?? 0,
      res.macroExpansion?.expansions.length ?? 0,
      res.confOverrides?.length ?? 0,
    );
  }

  const countsEl = root.querySelector<HTMLElement>('[data-role="status-counts"]');
  if (countsEl) {
    countsEl.innerHTML =
      `<button type="button" class="wb-btn wb-btn--ghost" data-open-tray="1" style="color:${eN ? "var(--spl-err)" : "var(--spl-ok)"}">${isZh ? `错误 ${eN}` : `Errors ${eN}`}</button>` +
      `<button type="button" class="wb-btn wb-btn--ghost" data-open-tray="1" style="color:${wN ? "var(--spl-warn)" : "var(--spl-text-soft)"}">${isZh ? `提醒 ${wN}` : `Notices ${wN}`}</button>` +
      `<button type="button" class="wb-btn wb-btn--ghost" data-open-tray="1" style="color:${oN ? "var(--spl-accent)" : "var(--spl-text-soft)"}">${isZh ? `优化 ${oN}` : `Perf ${oN}`}</button>`;
    countsEl.querySelectorAll("[data-open-tray]").forEach((b) => b.addEventListener("click", onToggleTray));
  }

  const fixBtn = root.querySelector<HTMLButtonElement>('[data-action="quick-fix"]');
  if (fixBtn) {
    const fLen = res.fixes?.filter(f => f.safe).length ?? 0;
    fixBtn.hidden = fLen === 0;
    if (fLen) fixBtn.textContent = isZh ? `一键修复 (${fLen})` : `AutoFix (${fLen})`;
  }

  const filterBtn = root.querySelector<HTMLButtonElement>('[data-role="float-filter-btn"]');
  if (filterBtn) {
    const n = res.filterStages?.length ?? 0;
    filterBtn.hidden = n === 0;
    filterBtn.textContent = isZh ? `过滤全景 (${n})` : `Filters (${n})`;
  }

  const envBtn = root.querySelector<HTMLButtonElement>('[data-action="open-env"]');
  if (envBtn) {
    const ov = res.confOverrides?.length ?? 0;
    envBtn.textContent = isZh ? (ov ? `环境与配置 · ${ov}` : "环境与配置") : ov ? `Env & Conf · ${ov}` : "Env & Conf";
  }
}

export function applyCanvasFocusHighlight(
  root: ShadowRoot | HTMLElement,
  lineage: FieldLineageGraph | undefined,
  focusedField: string | null,
  locale: Locale,
  onSelectField: (field: string | null) => void,
  canvasHandle?: SpatialCanvasHandle | null,
  lineageIndex?: FieldLineageIndex,
): void {
  const bar = root.querySelector<HTMLElement>('[data-role="provenance"]');
  if (bar) renderProvenanceBar(bar, lineage, focusedField, onSelectField, locale, lineageIndex);
  canvasHandle?.updateFocus(focusedField, Boolean(focusedField));
}

export function renderStudioSpatialCanvas(opts: {
  root: ShadowRoot | HTMLElement;
  result: ValidationResult;
  locale: Locale;
  foldAdjacent: boolean;
  expandedGroups: ReadonlySet<string>;
  highlightedStage: number | null;
  focusedField: string | null;
  onSelectSpan: (startOffset: number, endOffset: number, stageIndex: number) => void;
  onToggleField: (field: string | null) => void;
  onToggleFoldGroup: (gid: string) => void;
  onOpenDiagStage: (idx: number) => void;
  onOpenFilterStage?: (idx: number) => void;
}): SpatialCanvasHandle | null {
  const stageEl = opts.root.querySelector<HTMLElement>('[data-role="stage"]');
  if (!stageEl) return null;
  return mountSpatialTopologyCanvas({
    stageHost: stageEl,
    result: opts.result,
    locale: opts.locale,
    foldAdjacent: opts.foldAdjacent,
    expandedGroups: opts.expandedGroups,
    highlightedStage: opts.highlightedStage,
    focusedField: opts.focusedField,
    onSelectSpan: opts.onSelectSpan,
    onToggleField: opts.onToggleField,
    onToggleFoldGroup: opts.onToggleFoldGroup,
    onOpenDiagStage: opts.onOpenDiagStage,
    onOpenFilterStage: opts.onOpenFilterStage,
  });
}

export function mountStudioEditor(opts: {
  shell: HTMLElement;
  root: ShadowRoot | HTMLElement;
  initialValue: string;
  getLocale: () => Locale;
  getResult: () => ValidationResult;
  getMacros: () => Record<string, MacroDefinition>;
  getIndexCatalog: () => readonly IndexSchemaRecord[];
  getReferenceLookup: () => ReferenceLookup | null;
  onApplyFixedSpl: (fixed: string) => void;
  onOpenConfMacros: () => void;
  onChange: (nextSpl: string) => void;
  onCursorLine: (lineNum: number) => void;
}): SplCodeEditor | null {
  const cmHost = opts.shell.querySelector<HTMLElement>('[data-role="cm-host"]');
  if (!cmHost) return null;
  return new SplCodeEditor({
    parent: cmHost,
    root: opts.root instanceof ShadowRoot ? opts.root : undefined,
    initialValue: opts.initialValue,
    placeholderText: getStrings(opts.getLocale()).splPlaceholder,
    provider: {
      getLocale: opts.getLocale,
      getResult: opts.getResult,
      getMacros: opts.getMacros,
      getIndexCatalog: opts.getIndexCatalog,
      getReferenceLookup: opts.getReferenceLookup,
      onApplyFixedSpl: opts.onApplyFixedSpl,
      onOpenConfMacros: opts.onOpenConfMacros,
    },
    onChange: opts.onChange,
    onCursorLine: opts.onCursorLine,
  });
}
