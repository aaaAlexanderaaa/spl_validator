// Role: Calm daylight design tokens & Editor-First SPL Studio stylesheet (WCAG 2.2 AA, H2/H4 light surfaces, H3 dot-grid canvas, Apple Blue accent).
export const WORKBENCH_CSS = `
:host {
  --spl-bg-canvas: #f4f6f9;
  --spl-bg-surface: #ffffff;
  --spl-bg-subtle: #f8fafc;
  --spl-bg-canvas-grid: #fafbfd;
  --spl-border: #e2e8f0;
  --spl-border-strong: #cbd5e1;
  --spl-text: #0f172a;
  --spl-text-muted: #475569;
  --spl-text-soft: #64748b;
  --spl-accent: #0071e3;
  --spl-accent-hover: #005bb5;
  --spl-accent-soft: rgba(0, 113, 227, 0.09);
  --spl-ok: #0f766e;
  --spl-ok-bg: #ecfdf5;
  --spl-warn: #92400e;
  --spl-warn-bg: #fffbeb;
  --spl-err: #b91c1c;
  --spl-err-bg: #fef2f2;
  --spl-radius-lg: 14px;
  --spl-radius-md: 10px;
  --spl-radius-pill: 999px;
  --spl-shadow: 0 1px 2px rgba(15, 23, 42, 0.05), 0 8px 24px rgba(15, 23, 42, 0.05);
  --spl-ease: 185ms cubic-bezier(0.22, 1, 0.36, 1);
  --spl-font-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Inter", system-ui, sans-serif;
  --spl-font-mono: "SF Mono", ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace;
  display: block;
  color: var(--spl-text);
  font-family: var(--spl-font-sans);
  font-size: 13px;
  line-height: 1.5;
  box-sizing: border-box;
}
*, *::before, *::after { box-sizing: border-box; }

.wb-shell {
  position: relative;
  background: var(--spl-bg-surface);
  border: 1px solid var(--spl-border);
  border-radius: var(--spl-radius-lg);
  box-shadow: var(--spl-shadow);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  height: var(--spl-studio-height, auto);
}
.wb-shell[data-mode="compact"] { border-radius: 10px; box-shadow: none; }

/* Single quiet 46px Top Utility Bar */
.st-topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 46px;
  padding: 6px 14px;
  background: var(--spl-bg-surface);
  border-bottom: 1px solid var(--spl-border);
}
.wb-brand { display: flex; align-items: center; gap: 10px; min-width: 0; position: relative; }
.wb-title { font-size: 13.5px; font-weight: 650; letter-spacing: -0.015em; color: var(--spl-text); margin: 0; }
.wb-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }

.wb-status-pill {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 2px 10px; border-radius: var(--spl-radius-pill);
  font-size: 11.5px; font-weight: 600; font-variant-numeric: tabular-nums;
  border: 1px solid transparent; cursor: pointer; background: transparent; font-family: inherit;
}
.wb-status-pill[data-state="valid"] { background: var(--spl-ok-bg); color: var(--spl-ok); border-color: #a7f3d0; }
.wb-status-pill[data-state="invalid"] { background: var(--spl-err-bg); color: var(--spl-err); border-color: #fecaca; }
.wb-status-pill[data-state="warn"] { background: var(--spl-warn-bg); color: var(--spl-warn); border-color: #fde68a; }

.wb-tabs {
  display: inline-flex; background: var(--spl-bg-canvas); border: 1px solid var(--spl-border);
  border-radius: var(--spl-radius-pill); padding: 2px; gap: 2px;
}
.wb-tabs[hidden] { display: none; }
.wb-tab {
  appearance: none; border: none; background: transparent; color: var(--spl-text-muted);
  font: inherit; font-size: 11.5px; font-weight: 500; padding: 3px 10px;
  border-radius: var(--spl-radius-pill); cursor: pointer; transition: all var(--spl-ease); white-space: nowrap;
}
.wb-tab:hover { color: var(--spl-text); }
.wb-tab[aria-selected="true"] { background: var(--spl-bg-surface); color: var(--spl-accent); box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08); }

.wb-btn {
  appearance: none; border: 1px solid var(--spl-border); background: var(--spl-bg-surface); color: var(--spl-text-muted);
  font: inherit; font-size: 12px; font-weight: 500; padding: 4px 11px; border-radius: var(--spl-radius-pill);
  cursor: pointer; transition: all var(--spl-ease); white-space: nowrap;
}
.wb-btn:hover { background: var(--spl-bg-subtle); border-color: var(--spl-border-strong); color: var(--spl-text); }
.wb-btn--primary { background: var(--spl-accent); border-color: var(--spl-accent); color: #ffffff; }
.wb-btn--primary:hover { background: var(--spl-accent-hover); border-color: var(--spl-accent-hover); color: #ffffff; }
.wb-btn[aria-pressed="true"] { background: var(--spl-accent-soft); border-color: rgba(0, 113, 227, 0.35); color: var(--spl-accent); }
.wb-btn--ghost { border-color: transparent; background: transparent; padding: 3px 8px; }
.wb-btn--ghost:hover { background: var(--spl-bg-canvas); border-color: transparent; }
.wb-tab:focus-visible, .wb-btn:focus-visible, .wb-textarea:focus-visible, .wb-chip:focus-visible {
  outline: 2px solid var(--spl-accent); outline-offset: 2px;
}

/* Demo selector dropdown menu */
.st-demo-menu {
  position: absolute; top: 38px; left: 0; width: 390px; max-width: calc(100vw - 32px); max-height: 440px;
  overflow-y: auto; background: var(--spl-bg-surface); border: 1px solid var(--spl-border);
  border-radius: 12px; box-shadow: 0 14px 36px rgba(15, 23, 42, 0.14); padding: 6px; z-index: 45;
}
.st-demo-menu[hidden] { display: none; }
.st-demo-item {
  width: 100%; text-align: left; appearance: none; border: none; background: transparent;
  padding: 8px 10px; border-radius: 8px; cursor: pointer; display: flex; flex-direction: column; gap: 2px;
  font-family: inherit; transition: background var(--spl-ease);
}
.st-demo-item:hover { background: var(--spl-bg-subtle); }
.st-demo-item-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12.5px; font-weight: 600; color: var(--spl-text); }
.st-demo-item-sub { font-size: 11.5px; color: var(--spl-text-soft); }

/* Editor-First Main Split Workspace */
.st-split {
  display: flex; flex: 1; min-height: var(--spl-canvas-height, 520px); overflow: hidden;
  background: var(--spl-bg-surface);
}
.st-editor-pane {
  display: flex; flex-direction: column; flex: 0 0 var(--spl-split-left, 44%); min-width: 280px;
  background: var(--spl-bg-surface); overflow: hidden;
}
.st-split.is-canvas-hidden .st-editor-pane { flex: 1 1 100%; }
.st-split.is-canvas-hidden .st-divider, .st-split.is-canvas-hidden .st-canvas-pane { display: none; }

.st-divider {
  flex: 0 0 5px; cursor: col-resize; background: var(--spl-bg-canvas);
  border-left: 1px solid var(--spl-border); border-right: 1px solid var(--spl-border);
  transition: background var(--spl-ease);
}
.st-divider:hover, .st-divider.is-dragging { background: rgba(0, 113, 227, 0.22); }

.st-editor-subbar {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  padding: 6px 12px; background: var(--spl-bg-subtle); border-bottom: 1px solid #eef2f6; font-size: 11.5px;
}
.st-cm-host { flex: 1; min-height: 200px; overflow: hidden; display: flex; flex-direction: column; }
.st-cm-host > .cm-editor { flex: 1; height: 100%; min-height: 0; }

/* Bottom quiet status strip + collapsible diagnostics tray */
.st-statusbar {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  min-height: 36px; padding: 4px 12px; background: var(--spl-bg-subtle);
  border-top: 1px solid var(--spl-border); font-size: 11.5px;
}
.st-tray {
  max-height: 360px; overflow-y: auto; border-top: 1px solid var(--spl-border); background: var(--spl-bg-surface);
}
.st-tray[hidden] { display: none; }

/* Right Companion Canvas (H3 Dot Grid + tldraw floating bar + in-place filter tree) */
.st-canvas-pane {
  position: relative; flex: 1 1 auto; min-width: 280px; display: flex; flex-direction: column;
  background-color: var(--spl-bg-canvas-grid); overflow: hidden;
}
.wb-canvas-viewport {
  position: relative; flex: 1; min-height: 260px; overflow: hidden; cursor: grab;
  background-color: var(--spl-bg-canvas-grid);
  background-image: radial-gradient(#cbd5e1 1px, transparent 1px);
  background-size: 20px 20px; user-select: none;
}
.wb-canvas-viewport:active { cursor: grabbing; }
.wb-canvas-stage { transform-origin: 0 0; will-change: transform; width: max-content; height: max-content; }
.wb-canvas-viewport svg .spl-node, .wb-canvas-viewport svg .spl-edge { transition: opacity var(--spl-ease); }
.wb-canvas-viewport.has-focus svg .spl-node { opacity: 0.2; }
.wb-canvas-viewport.has-focus svg .spl-edge { opacity: 0.14; }
.wb-canvas-viewport.has-focus svg .spl-node.is-focused { opacity: 1; }
.wb-canvas-viewport.has-focus svg .spl-edge.is-focused { opacity: 1; stroke-width: 2.4; }
.wb-canvas-viewport svg .spl-node { cursor: pointer; }
.wb-canvas-viewport svg .spl-stage-filter, .wb-canvas-viewport svg .spl-stage-diag { cursor: pointer; }
.wb-canvas-viewport svg .spl-stage-filter:hover rect { filter: brightness(0.95); }

.st-canvas-subbar {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  padding: 5px 12px; background: var(--spl-bg-subtle); border-bottom: 1px solid #eef2f6; font-size: 11.5px;
}
.st-canvas-subbar .wb-btn { padding: 2px 9px; font-size: 11.5px; }
.st-float-sep { width: 1px; height: 14px; background: var(--spl-border); margin: 0 2px; }

.st-filter-sheet {
  position: absolute; inset: 0; background: var(--spl-bg-surface); z-index: 15;
  display: flex; flex-direction: column; overflow: hidden;
}
.st-filter-sheet[hidden] { display: none; }
.st-filter-sheet-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 12px; border-bottom: 1px solid var(--spl-border); background: var(--spl-bg-subtle);
}
.st-filter-sheet-body { flex: 1; overflow-y: auto; }

.wb-provenance {
  padding: 7px 12px; border-top: 1px solid var(--spl-border); background: var(--spl-bg-surface);
  display: flex; flex-direction: column; gap: 4px;
}
.wb-chip-row { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
.wb-chip {
  appearance: none; border: 1px solid var(--spl-border); background: var(--spl-bg-surface); color: var(--spl-text);
  font-family: var(--spl-font-mono); font-size: 11px; padding: 2px 8px; border-radius: var(--spl-radius-pill);
  cursor: pointer; transition: all var(--spl-ease);
}
.wb-chip:hover, .wb-chip[aria-pressed="true"] { border-color: var(--spl-accent); background: var(--spl-accent-soft); color: var(--spl-accent); }
.wb-chip--err { border-color: #fda4af; background: #fff1f2; color: #be123c; }
.wb-chip--err:hover, .wb-chip--err[aria-pressed="true"] { border-color: #e11d48; background: #ffe4e6; color: #9f1239; }
.wb-trace-detail { font-size: 11.5px; color: var(--spl-text-muted); font-variant-numeric: tabular-nums; }
.wb-trace-detail code { font-family: var(--spl-font-mono); font-size: 11px; background: var(--spl-bg-subtle); padding: 1px 5px; border-radius: 5px; border: 1px solid var(--spl-border); }

/* Slide-Over Drawers (0px when closed) */
.st-drawer-backdrop {
  position: absolute; inset: 0; background: rgba(15, 23, 42, 0.22); z-index: 35;
  display: flex; justify-content: flex-end;
}
.st-drawer-backdrop[hidden] { display: none; }
.st-drawer {
  width: min(680px, 92%); height: 100%; background: var(--spl-bg-surface);
  border-left: 1px solid var(--spl-border); box-shadow: -12px 0 36px rgba(15, 23, 42, 0.14);
  display: flex; flex-direction: column; overflow: hidden;
}
.st-drawer-head {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 10px 14px; border-bottom: 1px solid var(--spl-border); background: var(--spl-bg-subtle);
}
.st-drawer-body { flex: 1; overflow-y: auto; }

/* Responsive stack on narrow screens & compact MV3 popup */
.wb-shell[data-mode="compact"] .st-split { flex-direction: column; }
.wb-shell[data-mode="compact"] .st-editor-pane { flex: 0 0 auto; min-height: 185px; max-height: 260px; }
.wb-shell[data-mode="compact"] .st-cm-host { min-height: 115px; }
.wb-shell[data-mode="compact"] .st-divider { display: none; }
.wb-shell[data-mode="compact"] .st-canvas-pane { min-height: 255px; }
@media (max-width: 860px) {
  .st-split { flex-direction: column; }
  .st-editor-pane { flex: 0 0 auto; min-height: 220px; max-height: 50vh; }
  .st-divider { display: none; }
  .st-canvas-pane { min-height: 260px; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; }
}
`;
