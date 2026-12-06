---
name: spl-validator
description: Validate, expand macros, inspect field lineage, and optimize Splunk Enterprise 10.0 SPL queries using the single TypeScript spl-validator CLI, local official_conf snapshots, and SPL knowledge base.
---

# SPL Validator & Expert Skill

This thin skill runs directly against the main `spl_validator` repository—no forked validator copy is bundled.

## Repository Assets

- **Validator CLI**: `node typescript/runtime/dist/spl-validator.cjs` (or `spl-validator` binary / `npm run cli`)
- **Official Splunk 10.0.1 snapshots**: `data/official_conf/searchbnf.conf`, `data/official_conf/limits.conf`, `data/official_conf/help_splunk_10_0_snapshot.json`
- **Canonical SPL registry**: `data/registry/` (`commands.core.json`, `functions.core.json`, `limits.core.json`, `packs/*.json`)
- **SPL knowledge guides**: `data/kb/spl/` (`_overview.md`, `commands/`, `functions/`, `fundamentals/`, `patterns/`, `performance/`, `troubleshooting/`)

## Workflow

1. **Clarify target shape**: State input data (`index`, `sourcetype`, time window), expected output fields/shape, and whether caller `macros.conf` or lookup headers are supplied.
2. **Lookup syntax without dumping big files**: Never read `data/official_conf/searchbnf.conf` or `limits.conf` wholesale. Extract only the required stanza:
   ```bash
   node skill/scripts/extract-stanza.mjs --command stats
   node skill/scripts/extract-stanza.mjs --file limits.conf --stanza subsearch
   ```
3. **Validate with real macro expansion and field lineage**:
   ```bash
   node typescript/runtime/dist/spl-validator.cjs --format=json --strict --spl 'index=web | stats count BY host'
   node typescript/runtime/dist/spl-validator.cjs --format=json --macros path/to/macros.conf --file query.spl
   ```
   Exit codes: `0` valid (warnings allowed and surfaced), `1` validation error, `2` usage or context-load error.
4. **Apply safe fixes and verify**: Inspect `autofix` edits and `lineage` dropped/missing fields before finalizing the SPL.
5. **Reconcile drift offline**: Run `cd typescript && npm run audit:official` whenever updating built-in command, function, or limit metadata.
