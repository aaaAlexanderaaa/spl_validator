---
id: ADR-004
kind: decision
status: current
title: "Classic SPL 10.4.4: shared syntax, scoped values and additive views"
sources: [SRC-006]
affects: [ADR-001, ADR-002, ADR-003]
supersedes: []
---

# ADR-004: Separate source text, scoped values and public display identity

The 1.2.0 default is Enterprise 10.4.4 classic SPL. The 10.0 inventory remains an older, explicitly identified reference, not a 10.4 runtime. The [reviewed evidence](../../data/official_conf/classic_10_4_4.review.json) records version observations, URLs and conflicts independently of the native registry. Only illustrative contact and host values were de-identified in the older BNF; the command, grammar and alias inventory is unchanged. Strict audit checks those inventories, the reviewed deltas, signatures, generated data and package versions offline.

## Decision

1. Parse macro-expanded source once into typed scopes. Lexical offsets are half-open UTF-16 ranges. The AST stays expanded. UI ranges are original with optional expanded coordinates. Submission requires a command after a pipe; an editor must opt into incompleteness.
2. Classic `eval` and `where` use dot concatenation. Bare dotted names are legal in command field slots and search predicates. The AST, not a second text parser, supplies predicates to both filters and projections.
3. A request-scoped field transfer describes every assignment and branch. JSON is one projection of those values. Distinct structural paths may share a display label; never use that label as a key. Paths and assignment snapshots are additive, not changes to the old display syntax.
4. Preserve raw diagnostics and optimizations. Group equivalent facts before presentation; use scope, cause, evidence and source range, not English text or line alone. Local configuration overrides only the corresponding capacity. Dynamic values and disputed references stay explicit.
5. A one-click edit must pass snapshot and semantic checks. Guesses are previews, not safe edits. Verify the public package pair without publishing a release.

## Consequences

Existing consumers can continue using JSON 1.0 and raw codes. A host that renders canonical groups must not append legacy channels a second time. Static validity cannot establish instance-specific execution results. See the [core contract](../specs/core.md).
