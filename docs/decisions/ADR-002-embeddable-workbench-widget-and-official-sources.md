---
id: ADR-002
kind: decision
status: current
title: "Ship an embeddable markmap-style visualization workbench package and ground registry reconciliation in verified primary Splunk sources"
sources:
  - SRC-003
affects:
  - ADR-001
supersedes: []
---

# ADR-002: Embeddable Website Package (`@spl-validator/workbench`) & Primary Splunk Source Provenance

## Context & Problem

While executing the `ADR-001` roadmap (`T-02` through `T-10`), two additional requirements shaped the data pipeline and browser surface architecture:

1. **Authoritative primary Splunk references**: Community or local reference notes (such as sibling `../reference/docs/splunk.md`) mix official documentation links with informal notes and must not serve as a settlement authority on their own. Registry reconciliation needs verifiable primary Splunk Enterprise artifacts with reproducible extraction and provenance.
2. **Embeddable website integration with richer visualization**: Beyond a standalone HTML page and MV3 extension popup, the owner wants to embed the SPL workbench and interactive pipeline/field-lineage visualizer directly inside static or framework-based websites as a drop-in dependency (similar to `markmap` / `markmap-autoloader`).

## Chosen Approach

### 1. Primary Splunk Reference Provenance (`T-02`)

Reconciliation relies on verifiable primary sources ranked by settlement weight:

1. **Splunk Enterprise 10.0.1 configuration snapshots (`data/official_conf/`)**: Verbatim `searchbnf.conf` and `limits.conf` originally shipped in Splunk Enterprise `/opt/splunk/etc/system/default/` (also obtainable from the official `splunk/splunk` Docker image), consolidated from sibling `../spl-expert/official_conf/`.
2. **Official Splunk Enterprise Search Reference (`help.splunk.com`, 10.0 / 10.4)**: Verified accessible as complete SSR HTML via HTTP/2 `curl` (`commands-by-category`, `command-types`, `evaluation-functions`, `statistical-and-charting-functions`), used to cross-check command types, eval functions, and stats functions missing from `searchbnf.conf`.
3. **Official `splunk/security_content` corpus**: Real-world Splunk Threat Research Team detections (`detections/**/*.yml`) and macro definitions (`macros/**/*.yml`) used as the strict-mode regression and macro-expansion benchmark.
4. **Official `splunk/splunk-agent-skills` (Apache-2.0)**: Structural reference for keeping our repository's thin agent skill (`skill/SKILL.md`) aligned with official Splunk skill conventions without embedding a forked validator.

Sibling `../reference/docs/splunk.md` is used only as a discovery cross-check for missing edge cases or function categories; every registry entry is settled against primary Splunk artifacts.

### 2. Markmap-Style Embeddable Package (`@spl-validator/workbench`)

Instead of building a bespoke one-off HTML page and duplicating UI code inside the MV3 extension, the browser layer lives in a reusable workspace package **`@spl-validator/workbench`** (`typescript/workbench/`) built directly on `@spl-validator/core` with zero external runtime framework dependencies:

- **Programmatic API (Markmap-style)**:
  - `SplWorkbench.create(container, options)` — mounts a full interactive workbench or focused visualizer (`mode: 'workbench' | 'visualizer' | 'compact'`) and returns a handle (`setSpl`, `setContext`, `setMode`, `fit`, `getAnalysis`, `exportSvg`, `on`, `destroy`).
  - `renderSplDiagramSvg(spl, options)` — pure deterministic SVG generator for server-side/static build-time rendering or lightweight previews.
- **Declarative / Autoloader API (`markmap-autoloader` style)**:
  - Custom element `<spl-workbench>` with attributes (`mode`, `strict`, `macros`, `height`) and child SPL text.
  - Declarative mount `<div data-spl-workbench data-mode="visualizer">` discovered by `autoMountSplWorkbenches(root)` (compatible with static documentation generators such as `../reference`).
- **Distribution outputs**:
  - ESM (`dist/index.mjs`) + TypeScript declarations (`dist/index.d.ts`) for npm/bundler consumers.
  - Self-contained IIFE global bundle (`dist/spl-workbench.global.js`) + autoloader (`dist/autoloader.js`) with built-in style isolation (Shadow DOM by default, optional light DOM with `dist/spl-workbench.css`).
- **Direct reuse across all three browser surfaces**:
  1. Embedded in external websites / documentation portals.
  2. Standalone zero-server Static HTML Web App (`typescript/workbench/dist/app/index.html`).
  3. Standalone MV3 Chromium Extension (`typescript/extension/`), which mounts `@spl-validator/workbench` directly with zero local HTTP bridge.

### 3. Visualization Design

The interactive visualization canvas provides:

- **Stage-by-stage Pipeline & Field Lineage SVG Graph**: Dot-grid daylight canvas with smooth Bezier links connecting generating, streaming, transforming, and orchestrating stages and tracing every field's origin, transformation expression, lookup enrichment, rename, aggregation, or drop point.
- **Focus+Context Interaction**: Hovering or clicking any field or stage highlights its complete upstream/downstream provenance chain while dimming unrelated paths, accompanied by pan/zoom, fit-to-view, stage filters, and SVG export.
- **Synchronized Macro Expansion Diff**: Side-by-side original vs. expanded SPL with bidirectional span highlighting across nested macro calls.
- **Diagnostics & AutoFix Diff Preview**: Inline source markers, structured issue inspector, unified/side-by-side diff preview, and one-click safe AutoFix application.
- **Local `ProjectContext` Upload**: Browser-local file/drop ingestion for `macros.conf`, lookup `.csv` headers (header row only), and custom command pack JSON.

## Trade-Offs & Rejected Alternatives

- **Pulling React + React Flow + Tailwind into the embeddable widget**: Rejected because a markmap-style embeddable dependency should stay lightweight, zero-framework, Shadow-DOM isolated, and single-script loadable in static sites and MV3 extension popups without CSS leakage or bundler lock-in.
- **Building separate UIs for static HTML, MV3 extension, and website embeds**: Rejected because one `@spl-validator/workbench` package with `mode: 'workbench' | 'visualizer' | 'compact'` eliminates drift across all three surfaces.
