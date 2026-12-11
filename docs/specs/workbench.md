---
id: spec.workbench
name: "@spl-validator/workbench"
stage: usable
owns:
  - typescript/workbench/src/**
  - typescript/extension/src/**
---

# Module Spec: `@spl-validator/workbench` & Standalone MV3 Extension

## 1. Purpose & Boundaries

Zero-framework, Shadow-DOM-isolated TypeScript UI and visualization library built directly on `@spl-validator/core`, exposing a Markmap-style programmatic and declarative API for embedding interactive SPL inspection and field-lineage visualization in any website, static HTML workbench app, or standalone MV3 Chromium extension.

## 2. Public Interfaces

- `SplWorkbench.create(target, options)` -> controller (`setSpl`, `loadDemo`, `setContext`, `setMode`, `setLocale`, `focusField`, `fit`, `getAnalysis`, `exportSvg`, `destroy`); defaults to `locale: "zh-CN"` with one-click `EN` toggle
- `renderSplDiagramSvg(spl, options)` / `buildDisplayStages(lineage, options)` -> deterministic standalone SVG string with adjacent stage folding (`eval ×N`), `compactLogicalView` across independent filters, per-stage diagnostic badges, and filter stage markers
- `<spl-workbench>` custom element and `autoMountSplWorkbenches(root)` for `<div data-spl-workbench>` mounts (slim `spl-workbench.autoloader.js` omits the Reference encyclopedia)
- Full standalone SPL Studio (`dist/app/index.html` via `spl-workbench-full.global.js`) uses an **Editor-First split layout** (zero top-level feature tabs): CodeMirror 6 SPL editor on the left (~54%, resizable) with live SPL syntax highlighting, command-token wavy lint diagnostics + inline AutoFix, hover docs for 161 Splunk 10.0.1 commands / 155 functions / expanded macros / field provenance, context-aware autocomplete, inline `原始 SPL | 展开预览` toggle, and a collapsible bottom root-cause problems tray; collapsible dot-grid companion canvas on the right (~46%) with folded SVG lineage, tldraw-style single-line floating bar, and in-place Boolean Filter Tree overlay; plus on-demand right slide-over drawers for Environment/Index Fields/official `default + local` `.conf` overrides and the 10.0 Reference Hub.
- Modes: `workbench` (full Single-Query Deep Workbench), `visualizer` (interactive pipeline + filter tree + diagnostics widget for docs sites), and `compact` (extension popup / inline widget).

## 3. Hard Invariants

1. Zero network requests, zero local HTTP server dependency, and zero browser permissions in `typescript/extension/src/manifest.json`.
2. WCAG 2.2 AA contrast (`4.5:1` text, `3:1` controls/focus), visible `:focus-visible`, full keyboard navigation, `prefers-reduced-motion`, and clean light daylight surfaces without CSS leakage into host sites.
