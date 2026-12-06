---
id: spec.runtime
name: "@spl-validator/runtime"
stage: usable
owns:
  - typescript/runtime/src/**
---

# Module Spec: `@spl-validator/runtime`

## 1. Purpose & Boundaries

Node.js >= 22 LTS CLI, save-time hook runner, `macros.conf` reverse-impact validator, batch repository scanner (`JSON` / `Markdown` / `SARIF`), and lazy stdio NDJSON worker (with a zero-dependency Python stdlib wrapper) packaged into a single-file `spl-validator.cjs` bundle and optional standalone Node SEA executable.

## 2. Public Interfaces & Exit Codes

- Single query mode: `spl-validator [--spl <spl> | --file <path> | stdin] [--macros <macros.conf>] [--lookup-csv <file.csv>] [--pack <pack.json>] [--strict] [--fix] [--format text|json]`
- Save-time hook mode: `spl-validator hook --file <changed-file> [--repo <dir>] [--macros <macros.conf>]` (automatically triggers reverse-impact validation of dependent queries when `macros.conf` changes)
- Batch scan mode: `spl-validator batch <dir> [--format json|markdown|sarif] [--macros <macros.conf>] [--strict]`
- Worker mode: `spl-validator worker` (newline-delimited JSON stdin/stdout protocol for long-lived Python/host services)
- Deterministic exit codes: `0` valid, `1` validation errors, `2` usage or context-load error.

## 3. Hard Invariants

1. All SPL parsing, macro expansion, validation, lineage, and AutoFix logic lives in `@spl-validator/core`; runtime owns only filesystem loading (`ProjectContext` adapters) and I/O formatting.
2. `spl-validator.cjs` runs standalone on Node >= 22 LTS with zero external `node_modules` at runtime.
