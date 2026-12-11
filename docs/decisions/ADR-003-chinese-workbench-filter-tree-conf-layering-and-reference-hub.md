---
id: ADR-003
kind: decision
status: current
title: "Deliver a Chinese-first interactive SPL debugging workbench with boolean filter trees, smart eval folding, root-cause diagnostics, official default+local .conf layering, Search Bar context capture, deep optimization advice, and an authoritative Reference CheatSheet"
sources:
  - SRC-004
  - SRC-005
affects:
  - ADR-001
  - ADR-002
supersedes: []
---

# ADR-003: V2 Interactive Debugging Workbench, Official `.conf` Layering & Authoritative SPL Reference Hub

## Context & Problem

Running the V1 analyzer across 2,239 real `splunk/security_content` rules with all 270 official macros revealed four concrete usability and fidelity gaps on complex production SPL:

1. **Diagnostic overload & cryptic codes**: 164 real rules emit 10+ diagnostics (mainly cascading `FLD001`/`LIN001` warnings caused by an unexpanded macro or missing index field catalog), and internal codes (`SPL021`, `BEST008`, `LIN001`) are opaque to analysts.
2. **Horizontal sprawl & hidden filter semantics**: Real security detections chain 4–9 `eval` stages and 2–5 `where` stages with nested `AND`/`OR`/`NOT`/`IN` predicates. Flat ribbons sprawl off-screen, while Splunk `search` (`NOT → OR → AND`) and `where` (`NOT → AND → OR`) have opposite boolean precedence that must be parsed and visualized accurately.
3. **Zero-shell environment onboarding & configuration fidelity**: Most analysts only have Splunk Web Search Bar access (no `$SPLUNK_HOME` shell access) and need copy-paste discovery queries to import/store/edit per-index fields, macros, and official `default` + `local` `.conf` overrides (`limits.conf`, `macros.conf`, `props.conf`, `commands.conf`).
4. **Retiring legacy `../reference`**: The sibling `../reference` project is historical; its SPL CheatSheet and 3-stage element map belong directly inside `spl_validator`, backed strictly by Splunk 10.0.1 `searchbnf.conf`, `limits.conf`, and `help.splunk.com` 10.0 rather than informal notes, paired with runnable complex security demos—without bloating the lightweight embeddable website visualizer.

## Chosen Approach

### 1. Chinese-First UX, Code-Free Diagnostics & Root-Cause Grouping (`M-07`)

- **Default `zh-CN` UI with `EN` switch**: All labels, diagnostics, optimization guidance, and CheatSheet summaries default to plain modern Chinese.
- **Hide cryptic internal codes in UI**: Present **Category · Problem · Actionable Suggestion** in the workbench UI while keeping stable machine rule IDs internally in JSON/SARIF/CLI contracts and tests.
- **Root-cause grouping & 3-way sync**: Group cascading symptoms (for example, multiple unknown-field warnings caused by an unexpanded macro or missing index catalog) under their root cause, show per-stage diagnostic badges on the SVG graph, and synchronize selection across Source editor line highlight, SVG pipeline node, and Filter tree panel.

### 2. Dual-Precedence Filter Tree & Smart Stage Folding (`M-08`)

- **Boolean Filter AST (`analyzeFilters`)**: Parse `search` (`NOT → OR → AND`) and `where` (`NOT → AND → OR`) predicates into structured boolean trees showing both **retained (保留)** and **excluded (被过滤掉)** logic; also capture row-pruning stages (`regex`, `dedup`, `head`, `tail`).
- **Two-mode stage folding**:
  - **Default (faithful execution order)**: Collapse adjacent same-family stages (`eval ×N`, `rename ×N`, `spath ×N`) into expandable composite stage cards while preserving `where`/`search` filter barriers.
  - **Compact Logical View toggle (`紧凑逻辑视图`)**: Additionally group non-dependent `eval` stages separated by an independent filter into a labeled logical compute block while keeping pre-filter vs post-filter dependencies explicit.

### 3. Search Bar Context Capture, Official `default` + `local` `.conf` Layering & Deep Optimizer (`M-09`)

- **Built-in Splunk discovery queries & persistent local store**: Provide one-click copyable bounded SPL queries (`tstats` index×sourcetype inventory, bounded `head 2000 | fieldsummary maxvals=1`, and `| rest ... | tojson output_field=json | table json` for `macros.conf` and `limits.conf`), paste-to-import (TSV/CSV/JSONL), browser `localStorage` persistence + JSON export/import, and visual editing of per-`index` × `sourcetype` fields (tracking `observed` / `declared` / `unknown` provenance).
- **Official `.conf` layering**: Model `default/*.conf` (built-in Splunk 10.0.1 defaults) overridden at `stanza + key` granularity by user `local/*.conf` for `limits.conf`, `macros.conf`, `props.conf` (search-time `EXTRACT-*`, `FIELDALIAS-*`, `EVAL-*`, `LOOKUP-*`), and `commands.conf`, cleanly separated from analyzer warning switches.
- **High-signal query optimization engine**: Focus on bottlenecks Splunk's built-in optimizer cannot eliminate (missing `index=`/`sourcetype=`, leading wildcards, `join` vs `stats`/`lookup`, unbounded `transaction`, `sort 0`, `mvexpand`/`rex` before filtering, subsearch 10k truncation, `table *`, `tstats` acceleration opportunities).
- **Dashboard `$token$` tolerance**: Natively recognize `$token$` / `$token|s$` placeholders in SPL without false syntax errors, preparing clean seams for `M-11`.

### 4. Official-Backed Interactive Reference & Complex Demo Gallery (`M-10`)

- Auto-compile `data/official_conf/searchbnf.conf` (161 core commands, official `shortdesc`, `syntax`, `example1`, aliases), `data/official_conf/help_splunk_10_0_snapshot.json`, and `data/registry/` with curated Chinese core summaries and 10 real complex security/ops demos (`splunk/security_content`, `SplunkAdmins`, `MetricsExplorer`, optimization before/after).
- Keep the Reference CheatSheet modular so the lightweight embeddable `spl-workbench.autoloader.js` stays compact while the full Workbench and standalone Reference Hub expose the complete interactive 3-stage element map, instant search, live current-query command highlighting, and one-click complex demo loading (with bundled macros and fields).

### 5. Multi-Source Open-Source SPL Regression Corpora (`M-07`)

Expand regression verification beyond `splunk/security_content` (2,239 detections + 270 macros expanded end-to-end) to include real multi-domain SPL from `gjanders/SplunkAdmins`, `outcoldsolutions/MetricsExplorer`, `splunk/dashboard-studio-resources`, `rba-community/Opnsense_App_for_Splunk`, `olafhartong/ThreatHunting`, and `Tes3awy/splunk-ssl-cert-monitor`.

### 6. Independent Later Milestone (`M-11`)

Multi-panel **Dashboard Studio Visual Canvas & Input Token Editor** is tracked as an independent later milestone (`M-11`) so dashboard layout choreography never bloats the core SPL validator workbench.
