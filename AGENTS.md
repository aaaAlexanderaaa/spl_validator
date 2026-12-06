# Repository Working Agreement

`spl_validator` is an offline TypeScript static analyzer, macro expander, field-lineage inspector, AutoFix rewriter, and embeddable visualization workbench for Splunk Enterprise 10.0 SPL queries. This repository adopts the `template-project` engineering discipline (`2026.11.2`) at `[adoption]` stage `adopted`. Canonical policy settings live in [`docs-policy.toml`](docs-policy.toml).

## 1. Priority Order

1. **Data safety, public-repo hygiene, and requested outcome**: Never commit private domains, internal IPs, company names, personal-memory paths, or credentials to this public repository.
2. **Shared vocabulary and single source of truth**: Every authoritative fact, registry rule, threshold, or roadmap state has one owning file (`data/registry/*.json`, `docs/sources.toml`, `docs/decisions/ADR-*.md`, `docs/work.toml`, `docs-policy.toml`).
3. **Clear module boundaries, plain language, and file budgets**: Keep `@spl-validator/core` free of Node/DOM dependencies, keep hand-authored source files within `max_source_lines = 500`, and keep CSS within `max_style_lines = 300`.
4. **Real end-to-end verification**: Run real builds, CLI/worker/binary invocations, official reconciliation audits, test suites, and live browser checks on UI changes.
5. **Lineage and documentation sync**: Keep `docs/sources.toml`, `docs/decisions/`, `docs/specs/`, `ARCHITECTURE.md`, and `docs/work.toml` aligned whenever scope or contracts change.

## 2. Architecture & Ownership Rules

- **Single pure-TypeScript core (`typescript/core/`)**: All SPL lexing, parsing, macro expansion, semantic validation, field lineage, and AutoFix logic lives in `@spl-validator/core` with immutable `Registry` instances (zero module-global mutable state).
- **Native registry (`data/registry/`)**: Edit `data/registry/{commands.core.json,functions.core.json,limits.core.json,packs/*.json}` and regenerate `typescript/core/src/generated/registryData.ts` via `cd typescript && npm run registry:build`. Never edit `registryData.ts` by hand. Reconcile against `data/official_conf/` with `npm run audit:official -- --strict`.
- **Dual-mode runtime (`typescript/runtime/`)**: Node.js >= 22 LTS CLI bundled into single-file `spl-validator.cjs` (one-shot CLI, save-time & `macros.conf` reverse-impact hooks, `batch` -> JSON/Markdown/SARIF, lazy stdio NDJSON `worker` + zero-dependency `python/spl_validator_client.py`) and optional standalone Node SEA binary (`npm run build:sea`).
- **Shared browser surfaces (`typescript/workbench/` & `typescript/extension/`)**: `@spl-validator/workbench` provides the Markmap-style embeddable library (`SplWorkbench.create`, `<spl-workbench>`, `spl-workbench.autoloader.js`, `renderSplDiagramSvg`), standalone static HTML workbench (`dist/app/index.html`), and powers the zero-permission MV3 extension (`typescript/extension/`). Meet WCAG 2.2 AA contrast, keyboard navigation, `:focus-visible`, and `prefers-reduced-motion`.
- **Retired legacy code**: The frozen Python implementation (`spl_validator/`) and HTTP-backed extension (`browser_extension/`) were archived at Git tag `legacy-python-final` after Phase 3 parity acceptance.

## 3. Build, Test & Verification Commands

Requires **Node.js >= 22 LTS** (Python 3 stdlib optional only for testing `typescript/runtime/python/spl_validator_client.py`).

```bash
cd typescript
npm install
npm run registry:build               # compile data/registry/*.json
npm run audit:official -- --strict   # verify 0 drift vs Splunk 10.0.1 BNF, limits.conf, help.splunk.com 10.0
npm run build                        # build core, runtime (spl-validator.cjs), workbench, extension
npm test                             # run core, runtime, and workbench tests
npm run build:sea                    # package standalone Node 22 SEA executable (dist/sea/spl-validator)
```

## 4. Key Entrypoints

- System architecture: [`ARCHITECTURE.md`](ARCHITECTURE.md)
- Module contracts: [`docs/specs/core.md`](docs/specs/core.md), [`docs/specs/runtime.md`](docs/specs/runtime.md), [`docs/specs/workbench.md`](docs/specs/workbench.md)
- Decisions & owner quotes: [`docs/decisions/ADR-001-typescript-single-core-and-consolidation.md`](docs/decisions/ADR-001-typescript-single-core-and-consolidation.md), [`docs/decisions/ADR-002-embeddable-workbench-widget-and-official-sources.md`](docs/decisions/ADR-002-embeddable-workbench-widget-and-official-sources.md), [`docs/sources.toml`](docs/sources.toml)
- Roadmap & task queue: [`docs/work.toml`](docs/work.toml)
- JSON output contract: [`docs/contract/cli-json-output.schema.json`](docs/contract/cli-json-output.schema.json)
