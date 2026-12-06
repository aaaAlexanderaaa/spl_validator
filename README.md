# SPL Validator

Offline static analyzer, real macro expander, field-lineage inspector, deterministic AutoFix rewriter, and embeddable visualization workbench for **Splunk Enterprise 10.0** SPL queries.

Zero network calls. Zero live Splunk connection required. One pure-TypeScript engine (`@spl-validator/core`) running identically across Node.js CLI/hooks, standalone native binaries, embedded websites, static HTML, and MV3 browser extensions.

## Key Capabilities

- **Official Splunk 10.0 Registry**: 161 core commands, 20 official `searchbnf.conf` aliases, 3 built-in app packs (`mltk`, `security_addons`, `dbconnect`), 155 eval/stats functions, and reconciled `limits.conf` defaults (`npm run audit:official -- --strict` verifies zero gaps).
- **Real Macro Expansion (`ProjectContext`)**: Expands nested and parameterized backtick macros from `macros.conf` or YAML macro directories, detects recursion cycles (`MAC003`), argument count mismatches (`MAC002`), undefined macros (`MAC001`), and `iseval` macros (`MAC004`), and remaps every diagnostic back to the original `line:column`.
- **Pipeline Field Lineage (`LIN001`)**: Traces stage-by-stage field creation, `eval`, `rex`, `spath`, `lookup`, `rename`, `stats`/`timechart`/`eventstats`, and projection drops—resolving the exact upstream root fields and external lookup columns behind every output field.
- **Deterministic AutoFix & Diff**: Generates span-anchored safe and advisory rewrites (`SPL012` missing pipe, `SPL004` unclosed quotes, `SPL052` markdown fences, `BEST008` consecutive eval merge, `BEST002` explicit join type, `BEST007` `table *` expansion, lowercase base-search booleans) with unified diff preview.
- **Dual-Mode Hook CLI, Batch Scanner & Native Binary**: Single-file `spl-validator.cjs` (plus optional Node 22 SEA native executable) with one-shot CLI, save-time + `macros.conf` transitive reverse-impact hooks, batch repository scans (`JSON`, `Markdown`, `SARIF 2.1.0`), and lazy stdio NDJSON worker paired with a zero-dependency Python stdlib client.
- **Markmap-Style Embeddable Website Widget & Shared Workbench**: Drop `@spl-validator/workbench` into any website via ESM, `<spl-workbench>` custom element, `<div data-spl-workbench>` autoloader, or deterministic SSR SVG (`renderSplDiagramSvg`)—reused directly by the zero-server HTML workbench and zero-permission MV3 Chromium extension.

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
