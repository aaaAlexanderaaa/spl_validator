// Role: Scoped daylight design tokens and Shadow DOM stylesheet for @spl-validator/workbench (WCAG 2.2 AA, light cool-mist surface, Apple Blue accent).
export const WORKBENCH_CSS = `
:host {
  --spl-bg-canvas: #f5f7fa;
  --spl-bg-surface: #ffffff;
  --spl-bg-subtle: #f8fafc;
  --spl-bg-canvas-grid: #fafbfd;
  --spl-border: #dce3ec;
  --spl-border-strong: #b8c4d4;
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
  --spl-shadow: 0 1px 2px rgba(15, 23, 42, 0.05), 0 6px 20px rgba(15, 23, 42, 0.04);
  --spl-ease: 185ms cubic-bezier(0.22, 1, 0.36, 1);
  --spl-font-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", system-ui, sans-serif;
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
  background: var(--spl-bg-canvas);
  border: 1px solid var(--spl-border);
  border-radius: var(--spl-radius-lg);
  box-shadow: var(--spl-shadow);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.wb-shell[data-mode="compact"] { border-radius: 10px; box-shadow: none; }

.wb-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  background: var(--spl-bg-surface);
  border-bottom: 1px solid var(--spl-border);
}
.wb-brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
.wb-title { font-size: 13.5px; font-weight: 600; letter-spacing: -0.01em; color: var(--spl-text); margin: 0; }
.wb-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px;
  border-radius: var(--spl-radius-pill);
  font-size: 11.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.wb-status-pill[data-state="valid"] { background: var(--spl-ok-bg); color: var(--spl-ok); border: 1px solid #a7f3d0; }
.wb-status-pill[data-state="invalid"] { background: var(--spl-err-bg); color: var(--spl-err); border: 1px solid #fecaca; }
.wb-status-pill[data-state="warn"] { background: var(--spl-warn-bg); color: var(--spl-warn); border: 1px solid #fde68a; }

.wb-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.wb-tabs {
  display: inline-flex;
  background: var(--spl-bg-canvas);
  border: 1px solid var(--spl-border);
  border-radius: var(--spl-radius-pill);
  padding: 2px;
  gap: 2px;
}
.wb-tab {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--spl-text-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  padding: 4px 11px;
  border-radius: var(--spl-radius-pill);
  cursor: pointer;
  transition: background var(--spl-ease), color var(--spl-ease);
  white-space: nowrap;
}
.wb-tab:hover { color: var(--spl-text); }
.wb-tab[aria-selected="true"] {
  background: var(--spl-bg-surface);
  color: var(--spl-accent);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

.wb-btn {
  appearance: none;
  border: 1px solid var(--spl-border-strong);
  background: var(--spl-bg-surface);
  color: var(--spl-text);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  padding: 4px 11px;
  border-radius: var(--spl-radius-pill);
  cursor: pointer;
  transition: background var(--spl-ease), border-color var(--spl-ease), color var(--spl-ease);
}
.wb-btn:hover { background: var(--spl-bg-subtle); border-color: var(--spl-accent); color: var(--spl-accent); }
.wb-btn--primary { background: var(--spl-accent); border-color: var(--spl-accent); color: #ffffff; }
.wb-btn--primary:hover { background: var(--spl-accent-hover); border-color: var(--spl-accent-hover); color: #ffffff; }
.wb-btn[aria-pressed="true"] { background: var(--spl-accent-soft); border-color: var(--spl-accent); color: var(--spl-accent); }
.wb-tab:focus-visible, .wb-btn:focus-visible, .wb-textarea:focus-visible, .wb-chip:focus-visible {
  outline: 2px solid var(--spl-accent);
  outline-offset: 2px;
}

.wb-editor-wrap {
  padding: 12px 14px;
  background: var(--spl-bg-surface);
  border-bottom: 1px solid var(--spl-border);
}
.wb-editor-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.wb-label { font-size: 11.5px; font-weight: 600; color: var(--spl-text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
.wb-textarea {
  width: 100%;
  min-height: 92px;
  resize: vertical;
  padding: 10px 12px;
  border: 1px solid var(--spl-border-strong);
  border-radius: var(--spl-radius-md);
  background: var(--spl-bg-subtle);
  color: var(--spl-text);
  font-family: var(--spl-font-mono);
  font-size: 12.5px;
  line-height: 1.55;
  tab-size: 2;
}
.wb-textarea:focus { background: var(--spl-bg-surface); border-color: var(--spl-accent); }

.wb-body { padding: 12px 14px; display: flex; flex-direction: column; gap: 12px; min-height: 280px; }
.wb-panel {
  background: var(--spl-bg-surface);
  border: 1px solid var(--spl-border);
  border-radius: var(--spl-radius-md);
  overflow: hidden;
}
.wb-panel[hidden] { display: none; }

/* Lineage Spatial Canvas (H3 minimal dot grid + Focus+Context) */
.wb-canvas-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--spl-border);
  background: var(--spl-bg-surface);
}
.wb-legend { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; font-size: 11.5px; color: var(--spl-text-muted); }
.wb-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 4px; vertical-align: middle; }
.wb-canvas-viewport {
  position: relative;
  height: var(--spl-canvas-height, 360px);
  overflow: hidden;
  cursor: grab;
  background-color: var(--spl-bg-canvas-grid);
  background-image: radial-gradient(#cbd5e1 1.1px, transparent 1.1px);
  background-size: 20px 20px;
  user-select: none;
}
.wb-canvas-viewport:active { cursor: grabbing; }
.wb-canvas-stage { transform-origin: 0 0; will-change: transform; width: max-content; height: max-content; }
.wb-canvas-viewport svg .spl-node, .wb-canvas-viewport svg .spl-edge { transition: opacity var(--spl-ease); }
.wb-canvas-viewport.has-focus svg .spl-node { opacity: 0.2; }
.wb-canvas-viewport.has-focus svg .spl-edge { opacity: 0.14; }
.wb-canvas-viewport.has-focus svg .spl-node.is-focused { opacity: 1; }
.wb-canvas-viewport.has-focus svg .spl-edge.is-focused { opacity: 1; stroke-width: 2.4; }
.wb-canvas-viewport svg .spl-node { cursor: pointer; }

.wb-provenance {
  padding: 10px 12px;
  border-top: 1px solid var(--spl-border);
  background: var(--spl-bg-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.wb-chip-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.wb-chip {
  appearance: none;
  border: 1px solid var(--spl-border-strong);
  background: var(--spl-bg-surface);
  color: var(--spl-text);
  font-family: var(--spl-font-mono);
  font-size: 11.5px;
  padding: 3px 9px;
  border-radius: var(--spl-radius-pill);
  cursor: pointer;
  transition: all var(--spl-ease);
}
.wb-chip:hover, .wb-chip[aria-pressed="true"] {
  border-color: var(--spl-accent);
  background: var(--spl-accent-soft);
  color: var(--spl-accent);
}
.wb-trace-detail { font-size: 12px; color: var(--spl-text-muted); font-variant-numeric: tabular-nums; }
.wb-trace-detail code { font-family: var(--spl-font-mono); font-size: 11.5px; background: var(--spl-bg-surface); padding: 1px 5px; border-radius: 5px; border: 1px solid var(--spl-border); color: var(--spl-text); }

/* Diagnostics & AutoFix Diff */
.wb-split { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; padding: 12px; }
.wb-issue-list { display: flex; flex-direction: column; gap: 8px; }
.wb-issue {
  padding: 9px 11px;
  border-radius: var(--spl-radius-md);
  border: 1px solid var(--spl-border);
  background: var(--spl-bg-subtle);
}
.wb-issue[data-sev="error"] { border-left: 3px solid #dc2626; background: #fff8f8; }
.wb-issue[data-sev="warning"] { border-left: 3px solid #d97706; background: #fffdf5; }
.wb-issue-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-weight: 600; font-size: 12px; }
.wb-code { font-family: var(--spl-font-mono); font-size: 11.5px; color: var(--spl-accent); }
.wb-pos { font-family: var(--spl-font-mono); font-size: 11px; color: var(--spl-text-soft); font-variant-numeric: tabular-nums; }
.wb-sug { margin-top: 4px; font-size: 11.5px; color: var(--spl-text-muted); }

.wb-diff {
  font-family: var(--spl-font-mono);
  font-size: 12px;
  border: 1px solid var(--spl-border);
  border-radius: var(--spl-radius-md);
  overflow: auto;
  max-height: 260px;
  background: var(--spl-bg-surface);
}
.wb-diff-line { padding: 2px 10px; white-space: pre-wrap; word-break: break-word; }
.wb-diff-line[data-kind="remove"] { background: #fef2f2; color: #991b1b; }
.wb-diff-line[data-kind="add"] { background: #ecfdf5; color: #065f46; }
.wb-diff-line[data-kind="context"] { color: var(--spl-text-muted); }

/* Macro Side-by-Side Highlighter */
.wb-code-box {
  font-family: var(--spl-font-mono);
  font-size: 12px;
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
  padding: 10px 12px;
  background: var(--spl-bg-subtle);
  border: 1px solid var(--spl-border);
  border-radius: var(--spl-radius-md);
  min-height: 120px;
}
.wb-mac-span {
  border-radius: 4px;
  padding: 1px 3px;
  background: rgba(0, 113, 227, 0.11);
  border-bottom: 1.5px solid var(--spl-accent);
  cursor: pointer;
  transition: background var(--spl-ease);
}
.wb-mac-span[data-status="undefined"], .wb-mac-span[data-status="arity_mismatch"], .wb-mac-span[data-status="cycle"] {
  background: rgba(220, 38, 38, 0.11);
  border-bottom-color: #dc2626;
}
.wb-mac-span.is-active { background: rgba(0, 113, 227, 0.28); outline: 1px solid var(--spl-accent); }

.wb-dropzone {
  border: 1.5px dashed var(--spl-border-strong);
  border-radius: var(--spl-radius-md);
  padding: 12px;
  background: var(--spl-bg-subtle);
  text-align: center;
  color: var(--spl-text-muted);
  transition: border-color var(--spl-ease), background var(--spl-ease);
}
.wb-dropzone.is-over { border-color: var(--spl-accent); background: var(--spl-accent-soft); color: var(--spl-accent); }
.wb-empty { padding: 18px; text-align: center; color: var(--spl-text-soft); font-size: 12.5px; }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; }
}
`;
