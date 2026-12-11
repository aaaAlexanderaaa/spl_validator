// Role: Stylesheet for the wide Master-Detail Splunk 10.0 Reference Hub (<= 300 lines).
export const WORKBENCH_REF_CSS = `
/* Wide Master-Detail Reference Drawer */
.st-drawer[data-drawer="ref"] { width: min(840px, 94%); }
.st-drawer[data-drawer="ref"] .st-drawer-body { display: flex; flex-direction: column; overflow: hidden; padding: 0; }

.ref-shell { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--spl-bg-surface); }
.ref-header {
  display: flex; flex-direction: column; gap: 8px; padding: 10px 14px;
  border-bottom: 1px solid var(--spl-border); background: var(--spl-bg-subtle); flex-shrink: 0;
}
.ref-search-row { display: flex; align-items: center; gap: 8px; }
.ref-search-input {
  flex: 1; border: 1px solid var(--spl-border-strong); border-radius: 9px; padding: 6px 11px;
  font: inherit; font-size: 12.5px; background: #ffffff; color: var(--spl-text);
}
.ref-search-input:focus-visible { outline: 2px solid var(--spl-accent); outline-offset: 1px; border-color: var(--spl-accent); }
.ref-nav-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.ref-body { flex: 1; min-height: 0; display: flex; overflow: hidden; }
.ref-scroll-body { flex: 1; min-height: 0; overflow-y: auto; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }

/* Master-Detail 2-Column Split */
.ref-split { flex: 1; min-height: 0; display: flex; width: 100%; overflow: hidden; }
.ref-list-col {
  width: 268px; flex-shrink: 0; border-right: 1px solid var(--spl-border);
  display: flex; flex-direction: column; min-height: 0; background: #fafbfd;
}
.ref-filter-strip {
  display: flex; flex-wrap: wrap; gap: 4px; padding: 8px 10px;
  border-bottom: 1px solid #eef2f6; background: #ffffff; flex-shrink: 0;
}
.ref-fchip {
  appearance: none; border: 1px solid var(--spl-border); background: #ffffff; color: var(--spl-text-muted);
  border-radius: 999px; padding: 2px 8px; font-size: 11px; font-weight: 550; cursor: pointer;
}
.ref-fchip:hover { border-color: var(--spl-accent); color: var(--spl-accent); }
.ref-fchip[aria-pressed="true"] { background: var(--spl-accent); border-color: var(--spl-accent); color: #ffffff; }
.ref-list-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 6px; display: flex; flex-direction: column; gap: 2px; }
.ref-row {
  appearance: none; width: 100%; text-align: left; border: 1px solid transparent; background: transparent;
  border-radius: 8px; padding: 6px 9px; cursor: pointer; display: flex; flex-direction: column; gap: 2px;
  transition: background 100ms ease, border-color 100ms ease;
}
.ref-row:hover { background: #ffffff; border-color: #e2e8f0; }
.ref-row.is-selected { background: #eff6ff; border-color: #93c5fd; }
.ref-row-top { display: flex; align-items: center; gap: 6px; min-width: 0; }
.ref-row-name { font-family: var(--spl-font-mono); font-size: 12px; font-weight: 650; color: var(--spl-text); }
.ref-row.is-selected .ref-row-name { color: #005bb5; }
.ref-row-badge {
  font-size: 10px; font-weight: 600; padding: 0 5px; border-radius: 999px;
  background: #f1f5f9; color: #64748b; margin-left: auto; flex-shrink: 0;
}
.ref-row-badge--active { background: #dbeafe; color: #1d4ed8; }
.ref-row-sub {
  font-size: 11px; color: var(--spl-text-soft); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}

/* Sticky Always-Visible Right Detail Pane */
.ref-detail-col {
  flex: 1; min-width: 0; overflow-y: auto; padding: 14px 16px;
  display: flex; flex-direction: column; gap: 12px; background: #ffffff;
}
.ref-detail-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.ref-detail-title-row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.ref-detail-name { font-family: var(--spl-font-mono); font-size: 17px; font-weight: 700; color: var(--spl-text); }
.ref-doc-link { font-size: 11.5px; color: var(--spl-accent); text-decoration: none; font-weight: 550; white-space: nowrap; }
.ref-doc-link:hover { text-decoration: underline; }
.ref-summary-zh { font-size: 13px; line-height: 1.55; color: var(--spl-text); font-weight: 500; }
.ref-summary-en { font-size: 12px; line-height: 1.5; color: var(--spl-text-muted); }
.ref-code-card {
  border: 1px solid var(--spl-border); border-radius: 10px; background: #f8fafc; overflow: hidden;
}
.ref-code-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 5px 10px; border-bottom: 1px solid #e2e8f0; background: #f1f5f9;
}
.ref-code-pre {
  margin: 0; padding: 9px 11px; font-family: var(--spl-font-mono); font-size: 11.5px;
  line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; color: #0f172a;
}
.ref-code-note { padding: 6px 11px 0; font-size: 11.5px; color: var(--spl-text-muted); }
.ref-btn-copied, .wb-btn.is-copied { border-color: #10b981 !important; color: #047857 !important; background: #ecfdf5 !important; }
.ref-related-row { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
.ref-cross-hint {
  margin: 8px; padding: 9px 10px; border-radius: 9px; border: 1px dashed #93c5fd;
  background: #f0f9ff; font-size: 12px; color: #0369a1; display: flex; flex-direction: column; gap: 6px;
}

/* Grammar Traps & Demos */
.ref-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(310px, 1fr)); gap: 10px; }
.ref-demo-card {
  padding: 11px 12px; border-radius: 11px; border: 1px solid var(--spl-border);
  background: var(--spl-bg-surface); display: flex; flex-direction: column; gap: 7px;
}
.ref-grammar-body { font-size: 12.5px; line-height: 1.62; color: var(--spl-text-muted); }
.ref-inline-code {
  font-family: var(--spl-font-mono); font-size: 11.5px; padding: 1px 5px; border-radius: 5px;
  background: #f1f5f9; border: 1px solid #e2e8f0; color: #0f172a;
}

@media (max-width: 720px) {
  .ref-split { flex-direction: column; }
  .ref-list-col { width: 100%; max-height: 210px; border-right: none; border-bottom: 1px solid var(--spl-border); }
}
`;
