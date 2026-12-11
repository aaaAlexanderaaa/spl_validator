// Role: Additional daylight stylesheet tokens for CodeMirror hover/lint popovers, Filter Tree, Diagnostics Tray, Context/Conf Drawers, and Reference Hub.
export const WORKBENCH_EXTRA_CSS = `
.wb-label { font-size: 11px; font-weight: 600; color: var(--spl-text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
.wb-pos { font-family: var(--spl-font-mono); font-size: 11px; color: var(--spl-text-soft); font-variant-numeric: tabular-nums; }
.wb-empty { padding: 18px; text-align: center; color: var(--spl-text-soft); font-size: 12.5px; }
.wb-input {
  border: 1px solid var(--spl-border-strong); border-radius: 8px; padding: 5px 9px; font: inherit;
  font-size: 12px; background: var(--spl-bg-surface); color: var(--spl-text); min-width: 120px;
}
.wb-input:focus-visible { outline: 2px solid var(--spl-accent); outline-offset: 1px; border-color: var(--spl-accent); }
.wb-textarea {
  width: 100%; min-height: 92px; resize: vertical; padding: 9px 11px; border: 1px solid var(--spl-border-strong);
  border-radius: var(--spl-radius-md); background: var(--spl-bg-subtle); color: var(--spl-text);
  font-family: var(--spl-font-mono); font-size: 12px; line-height: 1.55;
}
.wb-textarea:focus { background: var(--spl-bg-surface); border-color: var(--spl-accent); }
.wb-editor-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.wb-split { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; padding: 12px; }
.wb-code-box {
  font-family: var(--spl-font-mono); font-size: 11.5px; line-height: 1.6; white-space: pre-wrap; word-break: break-word;
  padding: 9px 11px; background: var(--spl-bg-subtle); border: 1px solid var(--spl-border); border-radius: var(--spl-radius-md);
}
.wb-dropzone {
  border: 1.5px dashed var(--spl-border-strong); border-radius: var(--spl-radius-md); padding: 12px;
  background: var(--spl-bg-subtle); text-align: center; color: var(--spl-text-muted); font-size: 12px;
}
.wb-dropzone.is-over { border-color: var(--spl-accent); background: var(--spl-accent-soft); color: var(--spl-accent); }

/* CodeMirror 6 Hover & Lint Popover Cards */
.cm-spl-lint-card, .cm-spl-hover { padding: 8px 10px; display: flex; flex-direction: column; gap: 5px; }
.cm-spl-lint-head, .cm-spl-hover-head { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 12px; }
.cm-spl-hover-head code { font-family: var(--spl-font-mono); font-weight: 600; color: var(--spl-text); }
.cm-spl-hover-link { margin-left: auto; color: var(--spl-accent); text-decoration: none; font-size: 11.5px; font-weight: 500; }
.cm-spl-hover-link:hover { text-decoration: underline; }
.cm-spl-lint-body { font-size: 12px; color: var(--spl-text-muted); line-height: 1.5; }
.cm-spl-lint-sug { font-size: 11.5px; color: var(--spl-text); }
.cm-spl-lint-meta { font-size: 11px; color: var(--spl-text-soft); }
.cm-spl-hover-code {
  margin: 2px 0 0; padding: 6px 8px; border-radius: 7px; background: var(--spl-bg-subtle);
  border: 1px solid var(--spl-border); font-family: var(--spl-font-mono); font-size: 11.5px;
  white-space: pre-wrap; overflow-wrap: anywhere; color: var(--spl-text);
}

/* Diagnostics Tray & Optimization Cards */
.wb-diag-bar {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 12px; border-bottom: 1px solid var(--spl-border); background: var(--spl-bg-subtle);
}
.wb-issue-list { display: flex; flex-direction: column; gap: 7px; }
.wb-issue { padding: 8px 10px; border-radius: var(--spl-radius-md); border: 1px solid var(--spl-border); background: var(--spl-bg-subtle); }
.wb-issue[data-sev="error"] { border-left: 3px solid #dc2626; background: #fff8f8; }
.wb-issue[data-sev="warning"] { border-left: 3px solid #d97706; background: #fffdf5; }
.wb-issue-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-weight: 600; font-size: 12px; }
.wb-issue--clickable { cursor: pointer; transition: border-color var(--spl-ease), box-shadow var(--spl-ease); }
.wb-issue--clickable:hover { border-color: var(--spl-accent); box-shadow: 0 2px 8px rgba(0, 113, 227, 0.08); }
.wb-issue--opt { border-left: 3px solid #0071e3; background: #f8fbff; }
.wb-issue--opt[data-impact="high"] { border-left-color: #b45309; background: #fffdf5; }
.wb-issue-title { flex: 1; font-weight: 600; color: var(--spl-text); }
.wb-issue-body { margin-top: 4px; font-size: 12px; color: var(--spl-text-muted); line-height: 1.48; }
.wb-sug { margin-top: 4px; font-size: 11.5px; color: var(--spl-text-muted); }
.wb-cat-pill {
  display: inline-block; padding: 1px 8px; border-radius: var(--spl-radius-pill);
  font-size: 10.5px; font-weight: 600; background: #e2e8f0; color: #334155; white-space: nowrap;
}
.wb-cat-pill[data-sev="error"] { background: #fee2e2; color: #991b1b; }
.wb-cat-pill[data-sev="warning"] { background: #fef3c7; color: #92400e; }
.wb-cat-pill[data-sev="ok"] { background: #dcfce7; color: #166534; }
.wb-cat-pill--perf { background: #dbeafe; color: #1d4ed8; }
.wb-cat-pill--perf[data-impact="high"] { background: #ffedd5; color: #9a3412; }
.wb-cascade { margin-top: 7px; border-top: 1px dashed var(--spl-border); padding-top: 5px; font-size: 11.5px; }
.wb-cascade summary { cursor: pointer; color: var(--spl-accent); font-weight: 500; }
.wb-cascade-list { display: flex; flex-direction: column; gap: 4px; margin-top: 5px; }
.wb-cascade-item {
  display: flex; align-items: center; gap: 8px; padding: 4px 8px; border-radius: 6px;
  background: var(--spl-bg-surface); border: 1px solid var(--spl-border); cursor: pointer;
}
.wb-cascade-item:hover { border-color: var(--spl-accent); }
.wb-cascade-item > :nth-child(2) { flex: 1; }
.wb-diff {
  font-family: var(--spl-font-mono); font-size: 11.5px; border: 1px solid var(--spl-border);
  border-radius: var(--spl-radius-md); overflow: auto; max-height: 170px; background: var(--spl-bg-surface);
}
.wb-fix-box { padding: 8px 10px; border-radius: var(--spl-radius-md); border: 1px solid #bfdbfe; background: #f8fbff; }
.wb-fix-box > summary { list-style: none; }
.wb-fix-box > summary::-webkit-details-marker { display: none; }
.wb-diff-line { padding: 2px 9px; white-space: pre-wrap; word-break: break-word; }
.wb-diff-line[data-kind="remove"] { background: #fef2f2; color: #991b1b; }
.wb-diff-line[data-kind="add"] { background: #ecfdf5; color: #065f46; }
.wb-diff-line[data-kind="context"] { color: var(--spl-text-muted); }

/* Visual Boolean Filter Tree (De Morgan Keep/Drop + Live 3-Valued Simulator) */
.ft-wrap { padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; background: #f6f8fb; min-height: 100%; }
.ft-funnel-bar { display: flex; align-items: center; gap: 6px; padding-bottom: 6px; border-bottom: 1px solid var(--spl-border); }
.ft-funnel-sep { width: 1px; height: 16px; background: var(--spl-border-strong); margin: 0 2px; flex-shrink: 0; }
.ft-funnel-arrow { color: #94a3b8; font-size: 11px; }
.ft-chip-all { font-weight: 650; }
.ft-chip-pass { opacity: 0.72; border-style: dashed; }
.ft-ov-banner {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 12px; border-radius: 11px; background: #ffffff; border: 1px solid var(--spl-border);
}
.ft-ov-stats { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.ft-ov-stat { font-size: 11.5px; font-weight: 650; padding: 2px 9px; border-radius: 999px; background: #f1f5f9; color: #334155; }
.ft-ov-stat--scope { background: #e0f2fe; color: #0369a1; }
.ft-ov-stat--match { background: #dcfce7; color: #166534; }
.ft-ov-stat--exclude { background: #ffe4e6; color: #be123c; }
.ft-ov-sec {
  background: #ffffff; border: 1px solid var(--spl-border); border-radius: 12px; padding: 10px 12px;
  display: flex; flex-direction: column; gap: 8px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}
.ft-ov-sec--scope { border-left: 3.5px solid #0284c7; }
.ft-ov-sec--match { border-left: 3.5px solid #10b981; }
.ft-ov-sec--exclude { border-left: 3.5px solid #e11d48; background: #fffdfd; }
.ft-ov-sec-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
.ft-ov-badge { font-size: 12px; font-weight: 700; color: #0f172a; }
.ft-ov-badge--scope { color: #0369a1; }
.ft-ov-badge--match { color: #065f46; }
.ft-ov-badge--exclude { color: #be123c; }
.ft-ov-scope-pills { display: flex; flex-wrap: wrap; gap: 6px; }
.ft-scope-chip {
  appearance: none; font-family: var(--spl-font-mono); font-size: 12px; font-weight: 600;
  padding: 4px 10px; border-radius: 999px; background: #f0f9ff; border: 1px solid #bae6fd; color: #0c4a6e; cursor: pointer;
}
.ft-scope-chip:hover { border-color: #0284c7; background: #e0f2fe; }
.ft-ov-list { display: flex; flex-direction: column; gap: 6px; }
.ft-ov-comment {
  display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; font-weight: 600; color: #475569;
  padding: 3px 2px 0; margin-top: 2px;
}
.ft-ov-comment-mark { color: #0071e3; font-family: var(--spl-font-mono); font-weight: 700; }
.ft-ov-row {
  display: flex; align-items: flex-start; gap: 9px; padding: 8px 10px; border-radius: 10px;
  border: 1px solid #e2e8f0; background: #f8fafc; cursor: pointer; transition: border-color 120ms ease, box-shadow 120ms ease;
}
.ft-ov-row:hover { border-color: var(--spl-accent); box-shadow: 0 2px 8px rgba(0, 113, 227, 0.07); }
.ft-ov-row--exclude { background: #fff7f8; border-color: #fecdd3; }
.ft-ov-row--exclude:hover { border-color: #e11d48; box-shadow: 0 2px 8px rgba(225, 29, 72, 0.08); }
.ft-ov-num {
  flex-shrink: 0; width: 20px; height: 20px; border-radius: 999px; background: #e2e8f0; color: #334155;
  font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; margin-top: 1px;
}
.ft-ov-row--match .ft-ov-num { background: #dcfce7; color: #166534; }
.ft-ov-row--exclude .ft-ov-num { background: #ffe4e6; color: #be123c; }
.ft-ov-content { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.ft-ov-leaf { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.ft-ov-stage-btn {
  appearance: none; flex-shrink: 0; font-family: var(--spl-font-mono); font-size: 10.5px; font-weight: 600;
  padding: 2px 7px; border-radius: 999px; border: 1px solid #cbd5e1; background: #ffffff; color: #475569; cursor: pointer;
}
.ft-ov-stage-btn:hover { border-color: var(--spl-accent); color: var(--spl-accent); }
.ft-ov-compound { display: flex; flex-direction: column; gap: 5px; width: 100%; }
.ft-ov-compound-head { display: flex; align-items: center; gap: 6px; }
.ft-ov-compound-body { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.ft-ov-subitem {
  background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 3px 8px; max-width: 100%;
}
.ft-ov-joiner { font-family: var(--spl-font-mono); font-size: 10.5px; font-weight: 700; color: #64748b; }
.ft-in-box { display: flex; flex-direction: column; gap: 6px; width: 100%; }
.ft-in-box-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.ft-in-search {
  border: 1px solid #cbd5e1; border-radius: 999px; padding: 2px 9px; font-size: 11.5px;
  background: #ffffff; color: var(--spl-text); width: 148px; margin-left: auto;
}
.ft-in-search:focus-visible { outline: 2px solid var(--spl-accent); border-color: var(--spl-accent); }
.ft-in-toggle { font-size: 11px; padding: 2px 8px; }
.ft-in-empty { font-size: 11.5px; color: #94a3b8; padding: 2px 0; }
.ft-control-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.ft-sim-verdict {
  display: inline-flex; align-items: center; padding: 3px 10px; border-radius: 999px;
  font-size: 11.5px; font-weight: 600; background: #ffffff; border: 1px solid var(--spl-border); color: var(--spl-text-soft);
}
.ft-sim-verdict--keep { background: #ecfdf5; border-color: #6ee7b7; color: #065f46; }
.ft-sim-verdict--drop { background: #fff1f2; border-color: #fda4af; color: #be123c; }
.ft-formula-card {
  background: #ffffff; border: 1px solid #bfdbfe; border-radius: 11px; padding: 9px 12px;
  display: flex; flex-direction: column; gap: 5px; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
}
.ft-formula-card--drop { border-color: #fecdd3; background: #fffcfd; }
.ft-formula-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
.ft-formula-label { font-size: 11.5px; font-weight: 650; color: #1e40af; }
.ft-formula-card--drop .ft-formula-label { color: #be123c; }
.ft-formula-code {
  font-family: var(--spl-font-mono); font-size: 12px; line-height: 1.55; color: #0f172a;
  background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 7px; padding: 6px 9px;
  white-space: pre-wrap; overflow-wrap: anywhere;
}
.ft-tree-canvas { display: flex; flex-direction: column; gap: 10px; }
.ft-group {
  background: rgba(255, 255, 255, 0.92); border: 1px solid #dbe2ec; border-radius: 12px;
  padding: 9px 11px; display: flex; flex-direction: column; gap: 8px;
  border-left: 3.5px solid #6366f1; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}
.ft-group--or { border-left-color: #0284c7; background: #fbfdff; }
.ft-group.is-hit-keep { border-color: #34d399; border-left-color: #059669; box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.14); }
.ft-group.is-hit-drop { border-color: #fda4af; border-left-color: #e11d48; box-shadow: 0 0 0 2px rgba(225, 29, 72, 0.14); }
.ft-group-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ft-gate-pill {
  padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 650;
  background: #eef2ff; color: #3730a3; border: 1px solid #c7d2fe;
}
.ft-gate-pill--or { background: #e0f2fe; color: #0369a1; border-color: #bae6fd; }
.ft-group-cnt { font-size: 11px; color: #64748b; }
.ft-group-body { display: flex; flex-direction: column; gap: 7px; padding-left: 10px; border-left: 1.5px dashed #cbd5e1; }
.ft-leaf-card {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 7px 10px;
  cursor: pointer; transition: border-color 130ms ease, box-shadow 130ms ease;
}
.ft-leaf-card:hover { border-color: var(--spl-accent); box-shadow: 0 2px 8px rgba(0, 113, 227, 0.08); }
.ft-leaf-card.is-hit-keep { border-color: #10b981; background: #f3fdf8; }
.ft-leaf-card.is-hit-drop { border-color: #f43f5e; background: #fff5f6; }
.ft-leaf-main { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; flex: 1; }
.ft-expr { font-family: var(--spl-font-mono); font-size: 12px; font-weight: 600; color: #0f172a; }
.ft-field { font-family: var(--spl-font-mono); font-size: 12px; font-weight: 650; color: #0f172a; }
.ft-op { font-family: var(--spl-font-mono); font-size: 10.5px; font-weight: 700; padding: 1px 6px; border-radius: 999px; background: #e0f2fe; color: #0369a1; }
.ft-op--not { background: #ffe4e6; color: #be123c; }
.ft-group--not { border-left-color: #e11d48; background: #fff9fa; }
.ft-gate-pill--not { background: #ffe4e6; color: #be123c; border-color: #fda4af; }
.ft-in-list { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.ft-in-val { font-family: var(--spl-font-mono); font-size: 11px; padding: 1px 6px; border-radius: 6px; background: #f1f5f9; border: 1px solid #e2e8f0; color: #334155; }
.ft-hint { font-size: 11.5px; color: #64748b; }
.ft-tag { font-size: 10.5px; font-weight: 600; padding: 1px 7px; border-radius: 999px; white-space: nowrap; }
.ft-tag--warn { background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; }
.ft-tag--not { background: #ffe4e6; color: #be123c; border: 1px solid #fda4af; }
.ft-tag--info { background: #f3e8ff; color: #6b21a8; border: 1px solid #d8b4fe; }
.ft-tag--ok { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
.ft-eval-pill { margin-left: auto; font-size: 11px; font-weight: 650; padding: 1px 8px; border-radius: 999px; }
.ft-eval-pill--keep { background: #dcfce7; color: #166534; }
.ft-eval-pill--drop { background: #ffe4e6; color: #be123c; }
.ft-sim-btns { display: inline-flex; gap: 3px; flex-shrink: 0; }
.ft-sim-btn {
  appearance: none; width: 24px; height: 24px; border-radius: 999px; border: 1px solid #cbd5e1;
  background: #f8fafc; color: #64748b; font-size: 12px; font-weight: 700; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center; transition: all 120ms ease;
}
.ft-sim-btn--t:hover, .ft-sim-btn--t.is-on { background: #10b981; border-color: #059669; color: #ffffff; }
.ft-sim-btn--f:hover, .ft-sim-btn--f.is-on { background: #e11d48; border-color: #be123c; color: #ffffff; }

/* Drawers: Context, Conf Layering & Reference Hub */
.ctx-wrap { padding: 12px 14px; display: flex; flex-direction: column; gap: 12px; }
.ctx-top-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.ctx-inline-form { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.ctx-field { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--spl-text-muted); font-weight: 500; }
.ctx-query-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 9px; }
.ctx-query-card { padding: 9px 11px; border-radius: var(--spl-radius-md); border: 1px solid var(--spl-border); background: var(--spl-bg-subtle); display: flex; flex-direction: column; gap: 5px; }
.ctx-query-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; }
.ctx-query-head .wb-btn { white-space: nowrap; flex-shrink: 0; }
.ctx-query-desc { font-size: 11.5px; color: var(--spl-text-muted); }
.ctx-query-pre {
  margin: 0; padding: 6px 8px; border-radius: 7px; background: var(--spl-bg-surface);
  border: 1px solid var(--spl-border); font-family: var(--spl-font-mono); font-size: 11px;
  white-space: pre-wrap; overflow-wrap: anywhere; word-break: normal; color: var(--spl-text);
}
.ctx-catalog-list { display: flex; flex-direction: column; gap: 8px; }
.ctx-cat-card { padding: 9px; border-radius: var(--spl-radius-md); border: 1px solid var(--spl-border); background: var(--spl-bg-subtle); }
.ctx-field-pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: var(--spl-radius-pill); background: var(--spl-bg-surface); border: 1px solid var(--spl-border); font-family: var(--spl-font-mono); font-size: 11px; }
.ctx-pill-x { border: none; background: transparent; color: var(--spl-text-soft); cursor: pointer; padding: 0 2px; }
.ctx-add-field-row { display: flex; gap: 6px; margin-top: 7px; }
.ctx-add-field-row .wb-input { flex: 1; }
.conf-diff-bar { padding: 8px 10px; border-radius: 8px; background: #ecfdf5; border: 1px solid #a7f3d0; display: flex; flex-direction: column; gap: 5px; }
.conf-ov-pill { font-family: var(--spl-font-mono); font-size: 11px; padding: 2px 7px; border-radius: var(--spl-radius-pill); background: #fff; border: 1px solid #6ee7b7; color: #065f46; }
.conf-readonly { margin: 0; max-height: 240px; overflow: auto; color: var(--spl-text-muted); }

.ref-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; }
.ref-demo-card { padding: 11px; border-radius: var(--spl-radius-md); border: 1px solid var(--spl-border); background: var(--spl-bg-surface); display: flex; flex-direction: column; gap: 6px; }
.ref-stage-section { display: flex; flex-direction: column; gap: 7px; }
.ref-tile-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(108px, 1fr)); gap: 6px; }
.ref-tile {
  appearance: none; text-align: left; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--spl-border);
  background: var(--spl-bg-surface); cursor: pointer; display: flex; flex-direction: column; gap: 2px;
}
.ref-tile:hover { border-color: var(--spl-accent); background: var(--spl-bg-subtle); }
.ref-tile.is-in-query { border-color: var(--spl-accent); background: #eff6ff; box-shadow: inset 0 0 0 1px var(--spl-accent); }
.ref-tile.is-selected { background: var(--spl-accent); color: #ffffff; border-color: var(--spl-accent); }
.ref-tile-name { font-family: var(--spl-font-mono); font-size: 11.5px; font-weight: 600; }
.ref-tile-sub { font-size: 10px; opacity: 0.78; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ref-detail-card { padding: 11px 13px; border-radius: var(--spl-radius-md); border: 1px solid #bfdbfe; background: #f8fbff; display: flex; flex-direction: column; gap: 6px; }
.ref-detail-card a { color: var(--spl-accent); text-decoration: none; font-weight: 500; }
.ref-detail-card a:hover { text-decoration: underline; }
`;
