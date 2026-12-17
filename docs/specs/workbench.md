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
- `formatJsonSchemaPreview(node, options?)` / `buildJsonSchemaTree(result, options?)` -> zero-DOM pseudo-JSON schema preview formatter and output-schema tree view (also packaged in `@spl-validator/visuals` alongside expanded hover previews on topology `eval` nodes)
- `<spl-workbench>` custom element and `autoMountSplWorkbenches(root)` for `<div data-spl-workbench>` mounts (slim `spl-workbench.autoloader.js` omits the Reference encyclopedia)
- Full standalone SPL Studio (`dist/app/index.html` via `spl-workbench-full.global.js`) uses an **Editor-First split layout**: CodeMirror 6 SPL editor on the left (resizable) with live SPL syntax highlighting, command-token wavy lint diagnostics + inline AutoFix, hover docs for 161 Splunk 10.0.1 commands / 155 functions / expanded macros / field provenance, context-aware autocomplete, inline `原始 SPL | 展开预览` toggle, and a compact single-row expandable bottom Problems & Optimization tray; collapsible 1:1 vertical spatial topology canvas on the right with parallel `eval` DAG fan-out/convergence (and compact 2-column grid for large flat `eval`), single-color bidirectional field lineage ribbons, structured 3-lane complex `search` summaries, and an in-place **All-Stages Unified Filter Overview (`全部过滤 · 全景`)** with searchable collapsible `IN` sets, intact compound `NOT (A AND B)` exclusions, author `` ```...``` `` comments, De Morgan Keep/Drop duality, and 3-valued truth simulation; plus wide slide-over drawers for Environment/Index Fields/official `default + local` `.conf` overrides and a Master-Detail 10.0 Reference Hub with copy/insert actions.
- Modes: `workbench` (full Single-Query Deep Workbench), `visualizer` (interactive pipeline + filter tree + diagnostics widget for docs sites), and `compact` (extension popup / inline widget).

## 3. Hard Invariants

1. Zero network requests, zero local HTTP server dependency, and zero browser permissions in `typescript/extension/src/manifest.json`.
2. WCAG 2.2 AA contrast (`4.5:1` text, `3:1` controls/focus), visible `:focus-visible`, full keyboard navigation, `prefers-reduced-motion`, and clean light daylight surfaces without CSS leakage into host sites.

## 4. Classic 1.2.0 and the visuals-only package

`@spl-validator/visuals` takes `ValidationResult` objects from the matching core. It is ESM, with no editor or DOM requirement. `buildTopologyGraph(result)` uses original row/assignment offsets, value IDs and per-assignment JSON snapshots. Use `buildJsonSchemaTree(result).byPathId` for unambiguous lookup; keep `allFlattenedPaths` for display. `renderTopologySvg(result)` aliases `renderVerticalTopologySvg(result)` and returns `{svg,width,height}`. The filter overview preserves XOR, including negation and unknown truth values.

`SplWorkbenchOptions.liveEditing` is opt-in. The tray, badges and lint marks use canonical groups, not a second list of optimizations. Automatic actions request safe edits only. The offline reference keeps its older 10.0 documentation links; command options and analysis come from the active registry.
