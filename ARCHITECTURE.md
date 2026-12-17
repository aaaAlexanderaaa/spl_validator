---
id: system.root
name: "SPL Validator"
one_liner: "Offline TypeScript static analyzer, macro expander, field-lineage inspector, AutoFix rewriter, and embeddable visualization workbench for Splunk Enterprise 10.4.4 classic SPL queries."
stage: usable
---

# Architecture Overview

## 1. Positioning, Core Promises & Out-of-Scope Boundaries

`spl_validator` is an offline static analysis and visualization suite for **Splunk Enterprise 10.4.4 classic SPL** queries. It serves detection engineers maintaining SPL rules in Git repositories, documentation authors embedding interactive SPL pipeline diagrams in websites, security analysts inspecting searches in a browser or extension, and automated CI/hook pipelines checking generated SPL.

The system guarantees fully local, zero-network execution that checks syntax, command and function semantics against the reviewed 10.4.4 profile and archived 10.0 inventory, default `limits.conf` caps, real nested/parameterized macro expansion, stage-by-stage field origins and drop points, and deterministic AutoFix rewrites.

### Classic 1.2.0 request flow

`fidelity.ts` and macro expansion preserve source boundaries. `parseSimple` builds a scoped AST and `validateSearch.ts` attaches search predicates once. `analyzer/fieldTransfer*.ts` feeds lineage, field checks, projections and optimizations. `validate.ts` walks each typed branch, remaps published ranges and verifies proposed safe edits. `diagnostics/` assigns identities and groups evidence before the CLI and visuals consume it. See [ADR-004](docs/decisions/ADR-004-classic-analysis-contract.md).

### Current Architecture (`ADR-001`, `ADR-002`, `ADR-003` & `ADR-004` Delivered)

| Dimension | Implemented Architecture |
|---|---|
| Core engine | Single pure-TypeScript core (`@spl-validator/core`) with zero Node/DOM dependencies, immutable per-call `Registry` instances, and native Dashboard `$token$` / `$token|s$` lexing |
| Registry & `.conf` layering | Reviewed `data/official_conf/classic_10_4_4.review.json` plus native JSON under `data/registry/` audited with zero gaps against `data/official_conf/{searchbnf.conf,limits.conf,help_splunk_10_0_snapshot.json}` (`npm run audit:official -- --strict`), plus official Splunk `default` + `local` INI override layering (`limits.conf`, `macros.conf`, `props.conf`, `commands.conf`) and Search Bar `Index × Sourcetype` field catalog importers |
| Macro expansion | Real nested and parameterized backtick macro expansion (`macros.conf` + YAML macro dirs) with cycle (`MAC003`), arity (`MAC002`), undefined (`MAC001`), and `iseval` (`MAC004`) diagnostics plus exact original source-span remapping |
| Filter tree, lineage, optimizer & root-cause diagnostics | Dual-precedence boolean filter AST (`search` `NOT > OR > AND` vs `where` `NOT > AND > OR > XOR`) + row pruners with Keep vs Excluded trees, stage-by-stage `FieldLineageGraph` (`LIN001`), deep Splunk performance/efficiency optimizer honoring active `local/limits.conf`, bilingual (`zh-CN` default + `en`) code-free root-cause diagnostic grouping, and deterministic AutoFix edits |
| CLI, hooks & binary | Node.js >= 22 LTS `@spl-validator/runtime` bundled as single-file dual-mode `spl-validator.cjs` (one-shot CLI, save-time & `macros.conf` transitive reverse-impact hooks, `batch` -> JSON/Markdown/SARIF 2.1.0, lazy stdio NDJSON `worker` + zero-dependency Python stdlib `spl_validator_client.py`) plus reproducible standalone Node 22 SEA native binary (`npm run build:sea`) |
| Embeddable visualization, Chinese workbench & Reference Hub | Shared zero-framework `@spl-validator/workbench` library with Markmap-style programmatic (`SplWorkbench.create`), declarative (`<div data-spl-workbench>`, `<spl-workbench>`, slim `spl-workbench.autoloader.js`), and pure SVG (`renderSplDiagramSvg`) APIs supporting adjacent stage folding (`eval ×N`), Compact Logical View, stage diagnostic badges, 3-way Source/Graph/Filter click sync, persistent Search Bar context/conf UI, and the compiled Splunk 10.0 Reference & CheatSheet Hub (`npm run reference:build`) in `dist/app/index.html` plus zero-permission MV3 extension (`@spl-validator/extension`) |
| Consolidated reference assets | Official Splunk 10.0.1 `.conf` snapshots, `help.splunk.com` 10.0 reference snapshot, `data/reference/cheatsheet_zh.json`, `data/kb/spl/` guides, and thin `skill/SKILL.md` consolidated directly in this repository; legacy Python core (`spl_validator/`) and HTTP extension (`browser_extension/`) archived at Git tag `legacy-python-final` |

**Out of scope**: `spl_validator` operates strictly offline. Connecting to a live Splunk server, executing searches against indexed events, checking runtime index permissions, or querying live lookup tables belongs outside this repository.

## 2. End-to-End Validation & Visualization Pipeline

```mermaid
flowchart TD
  InSPL["Input SPL Query"] --> CtxMerge["Merge Optional ProjectContext (macros.conf, CSV headers, custom packs)"]
  CtxIn["Optional ProjectContext Payload"] --> CtxMerge
  CtxMerge --> MacroExp["Macro Expander (nested & parameterized expansion + span map)"]
  MacroExp -->|"Undefined / arity / cycle / iseval"| MacroDiag["Emit MAC001-MAC004 & Preserve Safe Call Site"]
  MacroDiag --> LexParse["Lexer & Split Pipeline/Expression Parser"]
  MacroExp -->|"Expanded SPL + SpanMap"| LexParse
  LexParse -->|"Syntax error"| AutoFix["AutoFix & Optimization Rewriter (span-anchored edits + diff)"]
  LexParse -->|"Valid AST"| SemReg["Command, Function, Limit, Semantic & Lookup-Schema Validators"]
  SemReg --> Lineage["Field Lineage Analyzer (stage graph, LIN001 dropped-field checks, root origins)"]
  Lineage --> Remap["Remap Diagnostics to Original SPL Line/Column"]
  Remap --> AutoFix
  AutoFix --> Surfaces["Delivery Surfaces (CLI/Hooks/Batch SARIF/NDJSON Worker/Node SEA · Embeddable @spl-validator/workbench · Static HTML App · MV3 Extension)"]
```

## 3. Bounded Subsystems, Narrow Interfaces & Forbidden Couplings

| Subsystem | Location | Spec | Public Interface & Responsibility |
|---|---|---|---|
| Pure Core Engine (`@spl-validator/core`) | `typescript/core/` | [`docs/specs/core.md`](docs/specs/core.md) | `validate`, `expandMacros`, `analyzeLineage`, `suggestFixes`, `applyFixes`, `createRegistry`, `parseMacrosConf`, `parseCsvHeader`, `buildValidationJsonDict`. Zero Node or DOM imports. |
| Dual-Mode CLI & Worker (`@spl-validator/runtime`) | `typescript/runtime/` | [`docs/specs/runtime.md`](docs/specs/runtime.md) | Single-file `spl-validator.cjs`, standalone Node SEA binary, filesystem `ProjectContext` loaders, `hook` reverse-impact runner, `batch` (JSON/Markdown/SARIF), stdio NDJSON `worker`, and Python stdlib `spl_validator_client.py`. |
| Embeddable Workbench (`@spl-validator/workbench`) | `typescript/workbench/` | [`docs/specs/workbench.md`](docs/specs/workbench.md) | Markmap-style `SplWorkbench.create`, `<spl-workbench>`, `autoMountSplWorkbenches`, `renderSplDiagramSvg`, Shadow DOM isolation, Focus+Context pan/zoom SVG lineage graph, macro highlight, AutoFix diff, local context upload, and standalone HTML app. |
| Standalone MV3 Extension (`@spl-validator/extension`) | `typescript/extension/` | [`docs/specs/workbench.md`](docs/specs/workbench.md) | Thin zero-permission MV3 popup mounting `@spl-validator/workbench` directly with zero local HTTP server. |

### Forbidden Couplings

| Forbidden Coupling | Why Banned |
|---|---|
| `@spl-validator/core` importing Node built-ins or browser DOM APIs | Keeps one identical engine running across Node CLI/SEA, website embeds, static HTML, and MV3 extensions |
| Outer surfaces implementing custom SPL parsing, regex macro expansion, or command allowlists outside `@spl-validator/core` | Prevents validation drift between CI hooks and browser UIs |
| Module-global mutable registry state inside `@spl-validator/core` | Prevents pack leakage across concurrent worker requests or multiple embedded widgets on one webpage |

## 4. Single Source of State & Hard Invariants

| Fact or Artifact | Authoritative Owner |
|---|---|
| Verbatim owner quotes | [`docs/sources.toml`](docs/sources.toml) (`SRC-001`–`SRC-005`) |
| Architecture decisions | [`docs/decisions/ADR-001-typescript-single-core-and-consolidation.md`](docs/decisions/ADR-001-typescript-single-core-and-consolidation.md), [`docs/decisions/ADR-002-embeddable-workbench-widget-and-official-sources.md`](docs/decisions/ADR-002-embeddable-workbench-widget-and-official-sources.md), [`docs/decisions/ADR-003-chinese-workbench-filter-tree-conf-layering-and-reference-hub.md`](docs/decisions/ADR-003-chinese-workbench-filter-tree-conf-layering-and-reference-hub.md) |
| Roadmap & task states | [`docs/work.toml`](docs/work.toml) |
| Discipline policy & budgets | [`docs-policy.toml`](docs-policy.toml) (`stage = "adopted"`, `max_source_lines = 500`) |
| Canonical SPL registry | `data/registry/{commands.core.json,functions.core.json,limits.core.json,packs/*.json}` (compiled via `npm run registry:build`) |
| Official Splunk 10.0 snapshots | `data/official_conf/{searchbnf.conf,limits.conf,help_splunk_10_0_snapshot.json}` |
| Machine-readable JSON contract | [`docs/contract/cli-json-output.schema.json`](docs/contract/cli-json-output.schema.json) (`1.0`) |
| Golden parity fixtures | `tests/golden/*.json` |

## 5. Entrypoints & Verification Checks

```bash
cd typescript
npm run registry:build               # compile data/registry/*.json -> core/src/generated/registryData.ts
npm run reference:build              # compile official 10.0 Reference + Chinese CheatSheet -> workbench/src/generated/referenceData.ts
npm run audit:official -- --strict   # verify reviewed 10.4.4 deltas and the archived 10.0 inventory
npm run build                        # build core, runtime (spl-validator.cjs), workbench (ESM/IIFE/autoloader/app), extension (MV3)
npm test                             # run core, runtime (+ Python stdlib worker), and workbench tests
npm run build:sea                    # package standalone Node 22 SEA native binary
npm run scan:detections -- --root /path/to/security_content/detections
```
