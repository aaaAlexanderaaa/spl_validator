# SPL Validator

Offline static analyzer, real macro expander, field-lineage inspector, deterministic AutoFix rewriter, and embeddable visualization workbench for **Splunk Enterprise 10.4.4 classic SPL** queries.

Zero network calls. Zero live Splunk connection required. One pure-TypeScript engine (`@spl-validator/core`) running identically across Node.js CLI/hooks, standalone native binaries, embedded websites, static HTML, and MV3 browser extensions.

## Classic SPL 1.2.0

The default is Enterprise 10.4.4 classic SPL, not SPL2. The [contract](docs/specs/core.md) documents profile selection, live-edit incompleteness, UTF-16 spans, safe-only edits, canonical diagnostic groups and JSON path identity. [Offline reconciliation](data/official_conf/classic_10_4_4.review.json) compares reviewed deltas and archived inventories. It cannot settle disputed runtime behavior.

## Key Capabilities

- **Classic SPL 10.4.4 Registry & `.conf` Override Layering**: 161 core commands, 20 official `searchbnf.conf` aliases, 3 built-in app packs (`mltk`, `security_addons`, `dbconnect`), 155 eval/stats functions, and authentic Splunk `default` + `local` INI layering (`limits.conf`, `macros.conf`, `props.conf`, `commands.conf`) that updates live limits, fields, and custom commands (`npm run audit:official -- --strict` checks the reviewed profile and archived coverage).
- **Real Macro Expansion & Search Bar Environment Capture**: Expands nested and parameterized backtick macros (`macros.conf` or Splunk `| rest ... | tojson` paste imports), supports Dashboard `$token$` / `$token|s$` placeholders, provides one-click copy Splunk discovery queries (`tstats`, bounded `fieldsummary maxvals=1`, `walklex`, `rest`), and persists per-`index × sourcetype` field schemas in `localStorage` + JSON backup.
- **Boolean Filter Trees, Smart Stage Folding & Field Lineage**: Parses dual-precedence boolean filter ASTs (`search`: `NOT > OR > AND` vs `where`: `NOT > AND > OR > XOR`) plus `regex`/`dedup`/`head`/`tail` into Keep vs Excluded trees; collapses consecutive `eval`/`rename`/`spath` stages (`eval ×N`) with an optional **Compact Logical View** across independent filters; traces stage-by-stage field origins (`LIN001`) and highlights diagnostics directly on SVG stage cards.
- **Chinese-First Plain-Language Root-Cause Diagnostics, Deep Optimizer & AutoFix**: Defaults to Chinese (`zh-CN`) with instant `EN` switch; hides internal rule codes in UI in favor of **Category · Problem · Suggestion**; collapses cascading unknown-field warnings under root causes; surfaces real Splunk performance bottlenecks (`index=*`, leading wildcards, early `mvexpand`/`rex`, `join`, `transaction`, `sort 0`, `table *`, `tstats` acceleration) with 3-way Source/Graph/Filter click sync and deterministic AutoFix diffs.
- **Archived Splunk 10.0 Interactive Reference & CheatSheet**: Standalone HTML workbench bundles 10 curated complex real-world demos (including `splunk/security_content` rules with macros & index fields) plus an interactive 3-stage element map (161 commands + 155 functions) with instant search, live highlighting of commands in the active query, and direct `help.splunk.com` 10.0 links.
- **Dual-Mode Hook CLI, Batch Scanner, Native Binary & Embeddable Widget**: Single-file `spl-validator.cjs` (plus Node 22 SEA executable), save-time + `macros.conf` reverse-impact hooks, batch SARIF 2.1.0, lazy stdio NDJSON worker + Python stdlib client, slim Markmap-style `spl-workbench.autoloader.js` / `<spl-workbench>` / `renderSplDiagramSvg`, standalone static HTML workbench, and zero-permission MV3 Chromium extension.

## Quick Start

Requires **Node.js >= 22 LTS**.

```bash
cd typescript
npm install
npm run build
npm test
```

### 1. CLI, Hooks, Batch SARIF & AutoFix

```bash
# Validate a single query (exit 0 valid, 1 invalid, 2 usage/context error)
node typescript/runtime/dist/spl-validator.cjs --strict --format=json \
  --macros path/to/macros.conf \
  --lookup-csv path/to/users.csv \
  --spl '`sysmon` EventCode=1 | stats count BY host'

# Preview unified AutoFix diff or print fixed SPL
node typescript/runtime/dist/spl-validator.cjs --diff --spl 'index=web status=500 or status=502 | eval a=1 | eval b=a+2'
node typescript/runtime/dist/spl-validator.cjs --fix  --spl 'index=web status=500 or status=502 | eval a=1 | eval b=a+2'

# Save-time hook (if macros.conf changes, automatically re-validates all transitively dependent rules)
node typescript/runtime/dist/spl-validator.cjs hook --file default/macros.conf --repo /path/to/rules-repo

# Batch repository scan (JSON, Markdown, or SARIF 2.1.0 for GitHub Code Scanning)
node typescript/runtime/dist/spl-validator.cjs batch /path/to/rules-repo --strict --format=sarif
```

### 2. Zero-Dependency Python Stdlib Worker Client

```python
from pathlib import Path
import sys
sys.path.insert(0, "typescript/runtime/python")
from spl_validator_client import SplValidatorClient

with SplValidatorClient() as client:
    res = client.validate("index=web | eval s=bytes/1000 | stats avg(s) AS avg_s BY host", strict=True)
    print(res["valid"], res["lineage"]["output_origins"]["avg_s"]["rootFields"])
```

### 3. Embed in Any Website (Markmap-Style)

**Declarative zero-config autoloader (static sites, docs, blogs):**

```html
<div data-spl-workbench data-mode="visualizer" data-height="320" data-title="Latency Pipeline">
index=web sourcetype=access_combined
| rex field=_raw "ms=(?<raw_ms>\d+)"
| eval duration_s = round(raw_ms / 1000, 2)
| stats avg(duration_s) AS avg_s perc95(duration_s) AS p95_s BY service
</div>
<script src="./spl-workbench.autoloader.js"></script>
```

**Or native Custom Element:**

```html
<spl-workbench mode="visualizer" height="280">
index=auth action=failure | eval score=count*2 | stats count BY user | where score > 10
</spl-workbench>
```

**Or programmatic ESM API (React, Vue, Astro, Vite, vanilla JS):**

```ts
import { SplWorkbench, renderSplDiagramSvg } from "@spl-validator/workbench";

const wb = SplWorkbench.create("#spl-host", {
  spl: "index=web | eval ms=duration*1000 | stats avg(ms) AS avg_ms BY host",
  mode: "workbench", // "workbench" | "visualizer" | "compact"
  strict: true,
});
wb.focusField("avg_ms");

// Pure zero-DOM SVG string for build-time / SSR static rendering:
const { svg } = renderSplDiagramSvg("index=web | stats count BY host");
```

### 4. Standalone HTML Workbench, MV3 Extension & Native Binary

- **Static HTML Workbench**: Open `typescript/workbench/dist/app/index.html` directly in any browser (plus `embed-demo.html`).
- **MV3 Chromium Extension**: Load `typescript/extension/dist/` as an unpacked extension in `chrome://extensions` (zero permissions, zero local server).
- **Standalone Native Binary (Node 22 SEA)**:
  ```bash
  cd typescript && npm run build:sea
  ./runtime/dist/sea/spl-validator --format=json --spl 'index=web | stats count BY host'
  ```

## Repository Layout

- `data/official_conf/` — Splunk Enterprise 10.0.1 `searchbnf.conf`, `limits.conf`, and `help.splunk.com` 10.0 reference snapshot
- `data/registry/` — Canonical JSON command, alias, function, limit, and app-pack definitions
- `data/kb/spl/` — Consolidated SPL reference guides
- `skill/` — Thin `SKILL.md` and `extract-stanza.mjs` consuming the single CLI
- `typescript/core/` — Pure `@spl-validator/core` engine
- `typescript/runtime/` — `@spl-validator/runtime` dual-mode CLI, hooks, batch scanner, NDJSON worker, Python stdlib client, and Node SEA packager
- `typescript/workbench/` — `@spl-validator/workbench` embeddable Markmap-style library and static HTML app
- `typescript/extension/` — Zero-permission standalone MV3 Chromium extension
- `docs/` — Architecture specs (`docs/specs/`), ADRs (`docs/decisions/`), owner quotes (`docs/sources.toml`), roadmap (`docs/work.toml`), JSON contract (`docs/contract/`)
- `tests/golden/` — Shared cross-version golden regression fixtures

*Note: The archived legacy Python implementation (`spl_validator/`) and HTTP-backed extension (`browser_extension/`) remain preserved in Git history at tag `legacy-python-final`.*
