// Role: Stylesheet for the 1:1 readable React-Flow/n8n-inspired vertical spatial SPL topology canvas (<= 300 lines).
export const WORKBENCH_TOPOLOGY_CSS = `
/* Spatial Dot-Grid Viewport (natural 1:1 scroll, never shrunk to illegible micro-text) */
.tp-canvas-wrap {
  position: relative; flex: 1; min-height: 260px; display: flex; flex-direction: column; overflow: hidden;
}
.tp-viewport {
  position: relative; flex: 1; min-height: 0; overflow: auto;
  background-color: #f6f8fb;
  background-image: radial-gradient(#d3dce8 1.05px, transparent 1.05px);
  background-size: 20px 20px;
}
.tp-zoom-wrap {
  transform-origin: 0 0; width: max-content; min-width: 100%; padding: 14px 16px 24px 16px;
}
.tp-stage {
  position: relative; min-width: 520px; max-width: 780px; margin: 0 auto;
}
.tp-svg {
  position: absolute; inset: 0; width: 100%; height: 100%;
  pointer-events: none; overflow: visible;
}
.tp-base-svg { z-index: 1; }
.tp-lin-svg { z-index: 3; }
.tp-rows {
  position: relative; z-index: 2; display: flex; flex-direction: column; gap: 15px;
  padding-right: 112px;
}

/* Tactile Daylight Node Card */
.tp-row { display: flex; align-items: center; gap: 18px; position: relative; }
.tp-row--stack { align-items: flex-start; }
.tp-card {
  position: relative; background: #ffffff; color: #0f172a;
  border: 1px solid rgba(15, 23, 42, 0.095); border-radius: 12px;
  padding: 10px 13px; min-width: 240px; max-width: 500px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04), 0 4px 12px rgba(15, 23, 42, 0.045);
  transition: border-color 150ms ease, box-shadow 150ms ease, opacity 160ms ease;
  cursor: pointer;
}
.tp-card--compact { padding: 7px 12px; min-width: 220px; }
.tp-card--spine { width: 156px; min-width: 156px; flex-shrink: 0; }
.tp-card:hover {
  border-color: rgba(0, 113, 227, 0.45);
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.05), 0 8px 20px rgba(0, 113, 227, 0.08);
}
.tp-card.is-selected {
  border-color: #0071e3;
  box-shadow: 0 0 0 2.5px rgba(0, 113, 227, 0.16), 0 8px 20px rgba(0, 113, 227, 0.1);
}
.tp-card--error { border-color: rgba(225, 29, 72, 0.42); background: #fffcfd; }

/* Circular Docking Ports */
.tp-port {
  position: absolute; width: 9px; height: 9px; border-radius: 999px;
  background: #ffffff; border: 2px solid #94a3b8;
  box-shadow: 0 0 0 2px #f6f8fb; z-index: 5; pointer-events: none;
}
.tp-port--t { top: -5px; left: 22px; }
.tp-port--b { bottom: -5px; left: 22px; }
.tp-port--l { left: -5px; top: 50%; transform: translateY(-50%); }
.tp-port--r { right: -5px; top: 50%; transform: translateY(-50%); }

/* Card Header + Pastel Geometric Icon Tiles */
.tp-head { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
.tp-icon {
  width: 26px; height: 26px; border-radius: 8px; flex-shrink: 0;
  display: inline-flex; align-items: center; justify-content: center;
  border: 1px solid transparent;
}
.tp-icon--source { background: #eef2ff; color: #4f46e5; border-color: #c7d2fe; }
.tp-icon--rename { background: #f5f3ff; color: #7c3aed; border-color: #ddd6fe; }
.tp-icon--eval { background: #ecfdf5; color: #059669; border-color: #a7f3d0; }
.tp-icon--filter { background: #f0f9ff; color: #0284c7; border-color: #bae6fd; }
.tp-icon--stats { background: #fffbeb; color: #b45309; border-color: #fcd34d; }
.tp-icon--table { background: #fffbeb; color: #b45309; border-color: #fde68a; }
.tp-icon--join { background: #eef2ff; color: #4338ca; border-color: #c7d2fe; }
.tp-icon--utility { background: #f1f5f9; color: #475569; border-color: #cbd5e1; }
.tp-icon--error { background: #fff1f2; color: #e11d48; border-color: #fda4af; }

.tp-title-col { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.tp-cmd-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.tp-cmd { font-family: var(--spl-font-mono); font-size: 13px; font-weight: 650; color: #0f172a; line-height: 1.25; }
.tp-sub { font-size: 11.5px; color: #64748b; line-height: 1.3; }
.tp-compact-code {
  font-family: var(--spl-font-mono); font-size: 12px; color: #475569;
  max-width: 310px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.tp-line-tag {
  font-family: var(--spl-font-mono); font-size: 10.5px; color: #94a3b8;
  font-variant-numeric: tabular-nums; margin-left: auto;
}

/* Badges: Macro, Granularity, Diagnostics, Actions */
.tp-macro-pill {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 1px 7px; border-radius: 999px; font-family: var(--spl-font-mono);
  font-size: 11px; font-weight: 550; background: #f5f3ff; color: #6d28d9;
  border: 1px solid #ddd6fe; max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.tp-macro-pill--err { background: #fff1f2; color: #be123c; border-color: #fda4af; }
.tp-macro-def {
  margin-top: 6px; padding: 4px 8px; border-radius: 7px; background: #f8fafc;
  border: 1px solid #e2e8f0; font-family: var(--spl-font-mono); font-size: 11px; color: #475569;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.tp-diag-btn {
  appearance: none; border: 1px solid #fde68a; background: #fffbeb; color: #92400e;
  border-radius: 999px; padding: 1px 7px; font-size: 11px; font-weight: 600;
  cursor: pointer; font-family: inherit; white-space: nowrap;
}
.tp-diag-btn--err { background: #fff1f2; border-color: #fda4af; color: #be123c; }
.tp-diag-btn--opt { background: #eff6ff; border-color: #bfdbfe; color: #1d4ed8; }
.tp-mini-btn {
  appearance: none; border: 1px solid #e2e8f0; background: #f8fafc; color: #475569;
  border-radius: 999px; padding: 1px 8px; font-size: 11px; font-weight: 500;
  cursor: pointer; font-family: inherit;
}
.tp-mini-btn:hover { border-color: #0071e3; color: #0071e3; background: #eff6ff; }
.tp-mini-btn--accent { border-color: #93c5fd; background: #eff6ff; color: #005bb5; font-weight: 600; }
.tp-mini-btn--accent:hover { background: #dbeafe; }

/* Field Chips & Explicit Prerequisite Mappings */
.tp-body { margin-top: 8px; display: flex; flex-direction: column; gap: 5px; }
.tp-chip-wrap { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
.tp-map-row { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; font-size: 12px; }
.tp-arrow { color: #94a3b8; font-size: 11.5px; font-weight: 600; }
.tp-expr-hint {
  font-family: var(--spl-font-mono); font-size: 11px; color: #64748b;
  max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.tp-fchip {
  appearance: none; display: inline-flex; align-items: center; gap: 4px;
  padding: 2px 8px; border-radius: 999px; font-family: var(--spl-font-mono);
  font-size: 11.5px; font-weight: 550; border: 1px solid #cbd5e1;
  background: #f8fafc; color: #334155; cursor: pointer; transition: all 120ms ease;
  white-space: nowrap;
}
.tp-fchip:hover { border-color: #0071e3; color: #005bb5; background: #eff6ff; }
.tp-fchip--out { background: #ecfdf5; border-color: #a7f3d0; color: #065f46; }
.tp-fchip--key { background: #eef2ff; border-color: #c7d2fe; color: #3730a3; }
.tp-fchip--unreg { background: #fffbeb; border-color: #f59e0b; border-style: dashed; color: #92400e; }
.tp-fchip--dropped { background: #fff1f2; border-color: #f43f5e; border-style: dashed; color: #be123c; }
.tp-health-tag {
  font-family: var(--spl-font-sans); font-size: 10px; font-weight: 600;
  padding: 0 4px; border-radius: 999px; background: rgba(15, 23, 42, 0.07);
}
.tp-fchip--unreg .tp-health-tag { background: #fef3c7; color: #92400e; }
.tp-fchip--dropped .tp-health-tag { background: #ffe4e6; color: #be123c; }

/* Spatial Fan-out Pills (Eval DAG & Boolean Railroad Gates) */
.tp-fan-col { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.tp-pill {
  position: relative; appearance: none; display: inline-flex; align-items: center; gap: 6px;
  background: #ffffff; border: 1px solid rgba(15, 23, 42, 0.11); border-radius: 999px;
  padding: 4px 10px; font-family: var(--spl-font-mono); font-size: 11.5px; font-weight: 550;
  color: #0f172a; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04), 0 3px 8px rgba(15, 23, 42, 0.035);
  cursor: pointer; transition: border-color 130ms ease, box-shadow 130ms ease, opacity 160ms ease;
  white-space: nowrap; max-width: 248px;
}
.tp-pill:hover { border-color: #0071e3; color: #005bb5; }
.tp-pill--eval { border-color: #a7f3d0; background: #fcfffd; color: #065f46; }
.tp-pill--merge { border-color: #34d399; background: #ecfdf5; color: #065f46; font-weight: 650; }
.tp-pill--filter { border-color: #bae6fd; background: #fbfdff; color: #0c4a6e; max-width: 100%; }
.tp-pill--not { border-color: #fecdd3; background: #fff8f9; color: #9f1239; max-width: 100%; }
.tp-fan-col .tp-pill--filter, .tp-fan-col .tp-pill--not { max-width: 268px; }
.tp-pill-txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.tp-pill-sub {
  font-size: 11px; font-weight: 450; color: #64748b;
  overflow: hidden; text-overflow: ellipsis; max-width: 122px;
}
.tp-op-pill {
  display: inline-flex; align-items: center; padding: 2px 7px; border-radius: 999px;
  font-family: var(--spl-font-mono); font-size: 10.5px; font-weight: 700;
  background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd;
}
.tp-op-pill--not { background: #ffe4e6; color: #be123c; border-color: #fecdd3; }
.tp-gate-series { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.tp-gate-or-box {
  display: flex; flex-direction: column; gap: 5px; padding: 6px 8px;
  border-radius: 10px; border: 1px dashed #93c5fd; background: rgba(240, 249, 255, 0.55);
}
.tp-gate-not-box {
  display: flex; flex-direction: column; gap: 6px; padding: 7px 9px; width: 100%;
  border-radius: 10px; border: 1px dashed #fda4af; background: rgba(255, 241, 242, 0.55);
}
.tp-gate-not-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.tp-comment-tag { font-size: 11px; font-weight: 550; color: #475569; font-style: italic; }
.tp-src-lanes { display: flex; flex-direction: column; gap: 7px; }
.tp-src-lane { display: flex; align-items: flex-start; gap: 7px; }
.tp-lane-lbl {
  flex-shrink: 0; font-size: 10.5px; font-weight: 700; padding: 2px 7px; border-radius: 6px;
  margin-top: 2px; min-width: 44px; text-align: center;
}
.tp-lane-lbl--scope { background: #e0f2fe; color: #0369a1; }
.tp-lane-lbl--match { background: #dcfce7; color: #166534; }
.tp-lane-lbl--exclude { background: #ffe4e6; color: #be123c; }
.tp-src-items { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; flex: 1; min-width: 0; }
.tp-eval-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px 10px; }
.tp-eval-cell {
  display: flex; align-items: center; gap: 5px; min-width: 0; padding: 3px 6px;
  border-radius: 8px; background: #f8fafc; border: 1px solid #eef2f7;
}
.tp-eval-val {
  font-family: var(--spl-font-mono); font-size: 10.5px; color: #64748b;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0;
}

/* Right-Docked Tributary Card (Join / Subsearch) & Expandable Drops / Filter Detail */
.tp-trib {
  position: relative; background: #f8faff; border: 1px solid #c7d2fe; border-radius: 11px;
  padding: 8px 11px; max-width: 260px; box-shadow: 0 2px 8px rgba(79, 70, 229, 0.06);
  transition: opacity 160ms ease;
}
.tp-trib--dashed { border-style: dashed; }
.tp-drop-details { margin-top: 6px; font-size: 11.5px; color: #92400e; }
.tp-drop-details summary { cursor: pointer; font-weight: 550; }
.tp-filter-inline {
  margin-top: 7px; padding: 7px 9px; border-radius: 8px; background: #f8fafc;
  border: 1px solid #e2e8f0; font-size: 11.5px; display: flex; flex-direction: column; gap: 4px;
}
.tp-filter-inline[hidden] { display: none; }

/* Single-Color Lineage Focus Mode (Apple Blue = active chain, Rose = dropped/broken — ZERO color collision) */
.tp-stage.has-lin .tp-card:not(.is-lin-hit):not(.is-lin-err),
.tp-stage.has-lin .tp-pill:not(.is-lin-hit):not(.is-lin-err),
.tp-stage.has-lin .tp-trib:not(.is-lin-hit):not(.is-lin-err) { opacity: 0.28; }
.tp-card.is-lin-hit, .tp-pill.is-lin-hit {
  border-color: #0071e3 !important;
  box-shadow: 0 0 0 2px rgba(0, 113, 227, 0.18), 0 4px 14px rgba(0, 113, 227, 0.12) !important;
}
.tp-card.is-lin-err, .tp-pill.is-lin-err {
  border-color: #e11d48 !important;
  box-shadow: 0 0 0 2px rgba(225, 29, 72, 0.2), 0 4px 14px rgba(225, 29, 72, 0.12) !important;
}
.tp-fchip.is-fc-hit { background: #0071e3 !important; border-color: #0071e3 !important; color: #ffffff !important; }
.tp-fchip.is-fc-hit .tp-health-tag { background: rgba(255, 255, 255, 0.22); color: #ffffff; }
.tp-fchip.is-fc-err { background: #e11d48 !important; border-color: #e11d48 !important; color: #ffffff !important; }
.tp-fchip.is-fc-err .tp-health-tag { background: rgba(255, 255, 255, 0.22); color: #ffffff; }

@keyframes tpFlow { to { stroke-dashoffset: -22; } }
.tp-lin-anim { stroke-dasharray: 6 5; animation: tpFlow 0.85s linear infinite; }
@media (prefers-reduced-motion: reduce) { .tp-lin-anim { animation: none; } }
`;
