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

- `validate(spl, options?)` -> `ValidationResult` (with optional `ProjectContext` macro expansion, immutable `Registry`, lineage, and AutoFix edits)
- `expandMacros(spl, context)` -> `MacroExpansionResult` (expanded SPL, span map back to original offsets, expansion tree, and macro diagnostics)
- `analyzeLineage(pipeline, options?)` -> `FieldLineageGraph` (stage nodes, field nodes, upstream provenance edges, dropped/missing diagnostics)
- `suggestFixes(spl, result)` / `applyFixes(spl, edits)` -> deterministic span-anchored AutoFix edits
- `createRegistry(options?)` / `DEFAULT_REGISTRY` -> immutable command/alias/function/pack registry compiled from `data/registry/*.json`
- `buildValidationJsonDict(result, options?)` -> contract `1.0`-compatible JSON payload

## 3. Hard Invariants

1. Zero module-global mutable registry state; custom command packs are scoped to an immutable `Registry` instance per call.
2. Zero Node built-in or DOM imports anywhere under `typescript/core/src/`.
3. Every hand-authored source file stays at or below `500` lines (`registryData.ts` is generated from `data/registry/*.json`).
