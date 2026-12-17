# Changelog

## v1.2.0

- Default to Enterprise 10.4.4 classic SPL. Separate submit errors from editor incompleteness and support fractional percentiles.
- Share UTF-16 source mapping, scoped grammar, per-assignment field transfer, JSON path identities and configured capacities across analysis and visuals.
- Keep JSON 1.0 and legacy diagnostics while exposing grouped bilingual evidence, partial results and snapshot-verified safe edits.
- Retain the older inventory for offline reconciliation. See [the migration contract](docs/specs/core.md).

## v1.0.0

First complete TypeScript single-core release (`@spl-validator/core`, `@spl-validator/runtime`, `@spl-validator/workbench`, and standalone MV3 extension) with full Splunk Enterprise 10.0.1 parity.

### Core Engine (`@spl-validator/core`)
- Official Splunk 10.0.1 registry compiled from `data/registry/*.json` (161 core commands, 20 BNF aliases, 3 built-in packs, 155 eval/stats functions, `limits.conf` thresholds) with strict zero-drift audit (`npm run audit:official -- --strict`).
- Real nested/parameterized backtick macro expansion (`macros.conf` + `| rest ... | tojson` import) with exact original source-span remapping and macro-aware deterministic AutoFix rewrites.
- Full `default + local` `.conf` INI layering (`limits.conf`, `macros.conf`, `props.conf`, `commands.conf`), Dashboard `$token$` / `$token|s$` tolerance, and index field catalog capture.
- Robust complex SPL parsing: Splunk inline `` ```...``` `` comment preservation and clause attachment, dotted-field `IN` / `NOT IN`, CIDR values, single-quoted field references in `where` / `eval` (`json_object(...)`, `match(...)`), and accurate field lineage (`LIN001`) + sequential `eval` / `lookup` / `tstats` tracking.
- Chinese-first plain-language root-cause diagnostics (`zh-CN` default + `EN` toggle) and deep performance optimizer.

### Dual-Mode Runtime (`@spl-validator/runtime`)
- Single-file `spl-validator.cjs` CLI supporting one-shot validation (`json`/`text`), `--fix`/`--diff`, save-time & `macros.conf` reverse-impact hooks, `batch` scanning (`json`/`markdown`/`sarif` 2.1.0), lazy stdio NDJSON `worker` + zero-dependency Python stdlib client (`spl_validator_client.py`), and Node 22 SEA packaging.

### SPL Studio Workbench & MV3 Extension (`@spl-validator/workbench`, `@spl-validator/extension`)
- Editor-First split layout powered by CodeMirror 6 (syntax highlighting, inline lint/AutoFix, hover docs, autocomplete, Original vs Expanded macro preview).
- 1:1 readable vertical spatial topology canvas: parallel `eval` DAG fan-out & convergence, compact 2-column grid for large flat `eval`, structured 3-lane summary for complex `search`, single-color bidirectional field lineage ribbons, and vertical SVG export.
- Unified **All-Stages Filter Overview (`全部过滤 · 全景`)** merging Scope, Must Match (with searchable collapsible large `IN` sets), and Exclusions across all stages with intact `NOT (A AND B)` blocks and preserved author `` ```comments``` ``, plus per-stage De Morgan Keep/Drop duality and 3-valued truth simulator.
- Compact single-row expandable IDE Problems & Optimization tray with inline `Diff` and one-click AutoFix.
- Wide Master-Detail Splunk 10.0 Reference Hub (161 commands + 155 functions + syntax traps + 10 real-world demos) with persistent global search, cross-tab hit counts, keyboard navigation, copy buttons, and direct `Insert into Editor` actions.
- Zero-permission standalone MV3 Chromium extension and Markmap-style embeddable autoloader (`spl-workbench.autoloader.js` / `<spl-workbench>`).
