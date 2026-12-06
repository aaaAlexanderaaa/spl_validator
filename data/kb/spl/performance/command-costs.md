# Command Cost Cheat Sheet (Splunk 10.0)

> **Problem Solved**: Which SPL commands tend to be “expensive”, and what are safer alternatives?

This page focuses on *search-time resource usage*: CPU, memory, and network transfer.

---

## Rule of Thumb

1. **Filter early** (prefer the base search line, then `where`).
2. **Reduce fields early** (`fields` / explicit `table`, avoid `table *`).
3. **Aggregate early** (reduce event volume before heavyweight work).
4. **Avoid commands that materialize large datasets** (global sort, join, transaction, mvexpand).

---

## High-Cost Commands (Common Pitfalls)

### `join` (dataset, subsearch-backed)

Why it’s costly:
- Loads subsearch results into memory and then matches/merges.
- Has default subsearch limits (truncation risk).

Prefer instead:
- `lookup` (streaming enrichment) when you can model the data as a lookup.
- `stats`/`eventstats` patterns to correlate within one dataset.
- Summary data (`tstats`, accelerated data models) when available.

### `transaction` (transforming, memory-heavy)

Why it’s costly:
- Must keep events in memory while building transactions.

Prefer instead:
- `stats min(_time) as start max(_time) as end BY <id>` and compute duration.
- Use explicit bounds: `maxspan=...`, `maxpause=...`, `maxevents=...`.

### `sort` (transforming, global ordering)

Why it’s costly:
- Sorting large result sets can be memory-intensive.

Prefer instead:
- Use built-in limits: `| sort <N> - <field>` (or `limit=<N>`).
- Use `top`/`rare` when the intent is “most/least common”.
- Aggregate first, then sort the smaller dataset.

### `mvexpand` (streaming, can explode event count)

Why it’s costly:
- Duplicates events for each multivalue entry (can multiply result size).

Prefer instead:
- Filter and `fields` first.
- Avoid expanding unless you truly need event-per-value.

### `rex` / `spath` (field extraction/parsing)

Why it’s costly:
- Runs per-event; complexity scales with event count and pattern complexity.

Prefer instead:
- Filter early first (base search or `where`) to reduce events before extraction.
- Prefer simpler patterns and minimal extracted fields.

### `map` / `foreach` (fan-out / repeated work)

Why it’s costly:
- Re-runs searches or applies logic repeatedly across many fields/rows.

Prefer instead:
- Use `stats`, `eventstats`, `streamstats`, or purpose-built aggregations where possible.
- Put tight bounds on `map` (for example `maxsearches=...`) and return minimal fields.

---

## Performance-Friendly Patterns

### “Top N” without sorting everything

```spl
... | stats sum(bytes) as bytes BY host
| sort 10 - bytes
```

### “Session duration” without transaction

```spl
... | stats min(_time) as start max(_time) as end BY session_id
| eval duration=end-start
```

### Enrichment without join

```spl
... | lookup user_info.csv user OUTPUT department
```

---

## Related Topics

- [optimization-techniques.md](optimization-techniques.md)
- [anti-patterns.md](anti-patterns.md)
- [limits-and-constraints.md](limits-and-constraints.md)

