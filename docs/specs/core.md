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

Pure TypeScript Splunk Enterprise 10.4.4 classic SPL static analysis engine with zero Node.js and zero browser DOM dependencies. Runs identically inside Node CLI/workers, embeddable website widgets, static HTML web apps, and MV3 browser extensions.

## 2. Public Interfaces

- `validate(spl, options?)` -> `ValidationResult` (with optional `ProjectContext`, `default + local` `.conf` layering, index catalog resolution, macro expansion, boolean `filterStages`, deep `optimizations`, lineage, and AutoFix edits)
- `expandMacros(spl, context)` -> `MacroExpansionResult` (expanded SPL, span map back to original offsets, expansion tree, and macro diagnostics)
- `analyzeLineage(pipeline, options?)` / `analyzeLineage(pipeline, expandedSpl, options?)` -> `FieldLineageGraph` (stage nodes, field nodes, upstream provenance edges, dropped/missing diagnostics)
- `analyzeOutputSchema(pipeline, spl, options?)` / `collectStageJsonSchemas(...)` / `flattenJsonSchemaNode(...)` -> `OutputSchemaSummary` (expanded `eval` JSON constructors/mutators/branches, cross-stage variable chaining, `stats`/`tojson`/projection pruning aligned with `lineage.finalFields`, and flattened paths for fleet-wide auditing)
- `analyzeFilters(pipeline, spl)` -> `FilterStageSummary[]` (dual-precedence `search` `NOT > OR > AND` vs `where` `NOT > AND > OR > XOR` boolean AST + row pruners with Keep vs Excluded summaries)
- `analyzeOptimizations(pipeline, spl, effectiveLimits?)` -> `OptimizationAdvice[]` (real Splunk performance/efficiency/reliability bottlenecks honoring active `local/limits.conf`)
- `groupDiagnosticsByRootCause(result, locale?)` -> `DiagnosticGroup[]` (bilingual `zh-CN`/`en` code-free diagnostic cards collapsing cascading symptoms under root causes)
- `resolveConfLayers(bundle)` / `mergeConfLayers(...)` -> official Splunk `default` + `local` INI layering for `limits.conf`, `macros.conf`, `props.conf`, and `commands.conf`
- `buildDiscoveryQueries(index, sourcetype)` / `parseIndexFieldsPaste(...)` / `parseMacrosImport(...)` / `parseLimitsImport(...)` -> Search Bar capture queries and smart TSV/CSV/JSONL importers
- `suggestFixes(spl, result)` / `applyFixes(spl, edits)` -> deterministic span-anchored AutoFix edits
- `createRegistry(options?)` / `DEFAULT_REGISTRY` -> immutable command/alias/function/pack registry compiled from `data/registry/*.json`
- `buildValidationJsonDict(result, options?)` / `buildValidationJsonDict(result, pipelineOrNull, options?)` -> contract `1.0`-compatible JSON payload

## 3. Hard Invariants

1. Zero module-global mutable registry state; custom command packs are scoped to an immutable `Registry` instance per call.
2. Zero Node built-in or DOM imports anywhere under `typescript/core/src/`.
3. Every hand-authored source file stays at or below `500` lines (`registryData.ts` is generated from `data/registry/*.json`).

## 4. Classic 1.2.0 contract

`validate(spl, { profile: "10.4.4" })` is the default. `"10.0"` selects the earlier classic configuration baseline, not SPL2 or exact runtime emulation. An explicit `registry` takes priority; its profile, packs, command aliases and function signatures follow branches throughout the request. A supplied pack is copied, never frozen in place. `DEFAULT_REGISTRY` exposes read-only collections. Source data lives in `data/registry/`; [reviewed capabilities](../../data/official_conf/classic_10_4_4.review.json) supplement the archived 10.0 inventory. The audit is offline, not a test against an instance.

- **Syntax.** `eval key=a.b` and `where a.b="x"` concatenate operands. Use `'a.b'` for one expression field; `search a.b=*` and `rex field=a.b` use a single field. Fractional `p`, `perc`, `exactperc` and `upperperc` ranks in [0,100] are supported. Refer to `Command.predicate` for structured search conditions. `cmd.options` remains a compatibility view, not a boolean tree or lossless list of repeated comparisons.
- **Editor state.** A trailing pipe fails submission with `SPL006`. `validate(spl, {liveEditing:true})` may retain a valid prefix and set `incomplete:true`. Do not submit an incomplete result. Revalidate in submission mode; `strict` controls other checks, not the trailing-pipe rule.
- **Coordinates.** Offsets count UTF-16 code units from zero. Lines and columns are one-based. Use `spl.slice(start.offset, end.offset)`; end is exclusive. Macro records describe both ranges; the AST remains in expanded coordinates. Public stage, issue, filter, optimization, schema and verified-edit views use original coordinates and may include `expandedStart` / `expandedEnd`. Never remap a published range twice. Standalone analyzers take the text in the AST's coordinate system.
- **Scopes.** The first child is still `cmd.subsearch`; use `cmd.subsearches ?? (cmd.subsearch ? [cmd.subsearch] : [])` for all children. Roles are `predicate`, `scalar`, `relation`, `rowAppend`, `colAppend`, `inherit`, `streamBranch`, `unionBranch` and `template`. Scope IDs start at `root` and add `/<parentStage>:<childOrdinal>`. Stage indices are zero-based and local. A source-only issue can have stage -1.
- **Values.** `lineage.branchStages` indexes nested stages by scope. `activeValueIds` and `presence` track visibility, separately from JSON shape, nullability and multivalue status. An assignment snapshot is keyed by `(scopeId, stageIndex, assignmentIndex)`; consume `valueId`, not just field name. An overwrite can lack a schema. `collectStageJsonSchemas` remains the last-write view. `outputSchema.fields` describes only final visible fields; `assignmentSnapshots` includes intermediate values.
- **JSON paths.** `path` is a display string. `segments` exclude `rootField` and discriminate `{kind:"key",key}`, `{kind:"dynamic",expr}`, `{kind:"index",index}` and `{kind:"each"}`. Treat `pathId` as an opaque key. For example, a literal key `"a.b"` and nested `"a"` / `"b"` can both display as `j.a.b` and carry `collision:true`. An optional key need not exist in every alternative. `partialReasons`, `macroExpansion.partial` and partial filter nodes flag unresolved inputs. For multi-pair `json_set_exact`, object and array descriptions disagree: candidate keys are optional and the result remains partial (`SPL055`).
- **Capacities.** `resolveLimit(command, configuredLimits, registry, role?)` separates units, origin, baseline, constraints and consequence. Supply actual overrides (`resolveConfLayers(...).configuredLimits`), not a baseline filled with fabricated instance settings. `join max` caps matches per left row; its right side uses the smaller of the join and search-results constraints. `append` and `appendcols` default to 50,000 unless `maxout` is explicit. The general subsearch reference remains 10,000 with a conflicting 100 in the spec until overridden. Search size counts UTF-8 bytes. Macro instance depth and local analysis budget are distinct.
- **Diagnostics.** `result.diagnostics` is the canonical Chinese group list; `groupDiagnosticsByRootCause(result,"en")` uses the same facts. Read `group.root.reasonId`, `params`, `profile`, `scopeId`, `stageId`, `start` and `end`. `codes` lists equivalent legacy subscriptions, `children` dependent findings, `fixIds` related edits. Raw `errors`, `warnings` and `optimizations` remain available. Do not append them to grouped cards.
- **Fixes.** Use `applyFixes(original, result.fixes ?? [], {onlySafe:true})` for automatic changes. Only verified proposals for the exact snapshot qualify. Check `appliedIds`, `skippedIds` and `skippedReasons`. Without `onlySafe` the API supports manual previews, including speculative fixes. Regenerate edits after text or context changes.
- **JSON 1.0.** `buildValidationJsonDict` adds fields without removing required keys. The legacy `warningGroups` filter applies to the flat warnings view; canonical diagnostics remain complete. `output_schema`, `macro_expansion`, `filter_stages` and `lineage` follow the [JSON schema](../contract/cli-json-output.schema.json). `package_version` is independent of `output_schema_version`.
