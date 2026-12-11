---
id: spec.core
name: "@spl-validator/core"
stage: usable
owns:
  - typescript/core/src/**
forbids_imports:
  - node:*
  - fs
  - path
  - child_process
  - window
  - document
  - chrome
---

# Module Spec: `@spl-validator/core`

## 1. Purpose & Boundaries

Pure TypeScript SPL static analysis engine with zero Node.js and zero browser DOM dependencies. Runs identically inside Node CLI/workers, embeddable website widgets, static HTML web apps, and MV3 browser extensions.

## 2. Public Interfaces

- `validate(spl, options?)` -> `ValidationResult` (with optional `ProjectContext`, `default + local` `.conf` layering, index catalog resolution, macro expansion, boolean `filterStages`, deep `optimizations`, lineage, and AutoFix edits)
- `expandMacros(spl, context)` -> `MacroExpansionResult` (expanded SPL, span map back to original offsets, expansion tree, and macro diagnostics)
- `analyzeLineage(pipeline, options?)` -> `FieldLineageGraph` (stage nodes, field nodes, upstream provenance edges, dropped/missing diagnostics)
- `analyzeFilters(pipeline, spl)` -> `FilterStageSummary[]` (dual-precedence `search` `NOT > OR > AND` vs `where` `NOT > AND > OR` boolean AST + row pruners with Keep vs Excluded summaries)
- `analyzeOptimizations(pipeline, spl, effectiveLimits?)` -> `OptimizationAdvice[]` (real Splunk performance/efficiency/reliability bottlenecks honoring active `local/limits.conf`)
- `groupDiagnosticsByRootCause(result, locale?)` -> `DiagnosticGroup[]` (bilingual `zh-CN`/`en` code-free diagnostic cards collapsing cascading symptoms under root causes)
- `resolveConfLayers(bundle)` / `mergeConfLayers(...)` -> official Splunk `default` + `local` INI layering for `limits.conf`, `macros.conf`, `props.conf`, and `commands.conf`
- `buildDiscoveryQueries(index, sourcetype)` / `parseIndexFieldsPaste(...)` / `parseMacrosImport(...)` / `parseLimitsImport(...)` -> Search Bar capture queries and smart TSV/CSV/JSONL importers
- `suggestFixes(spl, result)` / `applyFixes(spl, edits)` -> deterministic span-anchored AutoFix edits
- `createRegistry(options?)` / `DEFAULT_REGISTRY` -> immutable command/alias/function/pack registry compiled from `data/registry/*.json`
- `buildValidationJsonDict(result, options?)` -> contract `1.0`-compatible JSON payload

## 3. Hard Invariants

1. Zero module-global mutable registry state; custom command packs are scoped to an immutable `Registry` instance per call.
2. Zero Node built-in or DOM imports anywhere under `typescript/core/src/`.
3. Every hand-authored source file stays at or below `500` lines (`registryData.ts` is generated from `data/registry/*.json`).
