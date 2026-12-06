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

- `SplWorkbench.create(target, options)` -> controller (`setSpl`, `setContext`, `setMode`, `fit`, `getAnalysis`, `exportSvg`, `on`, `destroy`)
- `renderSplDiagramSvg(spl, options)` -> deterministic standalone SVG string for static docs or previews
- `<spl-workbench>` custom element and `autoMountSplWorkbenches(root)` for `<div data-spl-workbench>` mounts
- Modes: `workbench` (full Single-Query Deep Workbench: editor, diagnostics + AutoFix diff, side-by-side macro highlight, interactive field lineage graph, local `macros.conf`/CSV upload), `visualizer` (interactive pipeline + field-lineage + macro diagram for docs sites), and `compact` (extension popup / inline widget).

## 3. Hard Invariants

1. Zero network requests, zero local HTTP server dependency, and zero browser permissions in `typescript/extension/src/manifest.json`.
2. WCAG 2.2 AA contrast (`4.5:1` text, `3:1` controls/focus), visible `:focus-visible`, full keyboard navigation, `prefers-reduced-motion`, and clean light daylight surfaces without CSS leakage into host sites.
