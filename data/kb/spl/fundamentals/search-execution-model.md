# Search Execution Model (Splunk 10.0)

> **Problem Solved**: How does Splunk process my search?
> **Source**: KR 1.3, KR 4.2

---

## Overview

Understanding how Splunk executes searches helps you:
- Write more efficient queries
- Debug performance issues
- Predict resource usage

---

## Architecture: Indexers vs Search Head

| Component | Role | Runs |
|-----------|------|------|
| **Search Head** | Coordinates search, merges results | Centralized commands |
| **Indexers** | Store data, initial processing | Distributable commands |

```
[Search Head] ─────────────────────────────────────────
       │                                │
       │ ← Merge results                │ Dispatch search
       │                                ↓
[Indexer 1] ─ [Indexer 2] ─ [Indexer 3] ─ [Indexer N]
       │                                │
       │ ← Return partial results       │ Execute distributable
       │                                │ commands locally
```

---

## Command Types

### Distributable Streaming

- Run **in parallel** on indexers
- Most efficient - data reduced before transfer
- Examples: `eval`, `where`, `fields`, `rename`, `rex`, `lookup`

```spl
| Run on indexers - very efficient
index=web status=200 | eval bytes_mb = bytes/1024/1024 | fields _time, host, bytes_mb
```

### Centralized Streaming

- Run **on search head only**
- Require all data to be transferred first
- Examples: `head`, `tail`, `sort`, `streamstats`

```spl
| sort forces all data to search head
index=web | sort - _time | head 100
```

### Transforming

- **Aggregate** data, reduce result set
- Run on search head
- Examples: `stats`, `chart`, `timechart`, `top`, `rare`

```spl
| stats reduces millions of events to few rows
index=web | stats count BY host
```

### Generating

- **Create** events (must be first command)
- Examples: `search`, `makeresults`, `inputlookup`, `tstats`

```spl
| First command generates events
| makeresults count=10 | eval id = random()
```

---

## Search Phases

```
1. PARSING ─→ 2. DISPATCH ─→ 3. STREAMING ─→ 4. REPORTING ─→ 5. PRESENTATION
```

### Phase 1: Parsing

- Validate syntax
- Optimize query (reorder lispy expressions)
- Determine execution plan

### Phase 2: Dispatch

- Send to indexers
- Start timeline (bloom filter scan)

### Phase 3: Streaming

- Indexers execute distributable commands
- Results stream back to search head
- Centralized streaming commands run

### Phase 4: Reporting

- Transforming commands aggregate data
- Final calculations

### Phase 5: Presentation

- Format for display
- Apply field formats

---

## Optimization: Push Down

Splunk "pushes down" operations to indexers when possible:

| Command | Pushed Down? |
|---------|--------------|
| `eval` | ✅ Yes |
| `where` | ✅ Yes |
| `fields` | ✅ Yes |
| `lookup` | ✅ Yes |
| `rex` | ✅ Yes |
| `stats` | ✅ Partial (pre-aggregation) |
| `head` | ❌ No |
| `sort` | ❌ No |
| `streamstats` | ❌ No |

### Optimization Pattern

```spl
| Good: Filter early, reduces data transfer
index=web status=200 | stats count BY host

| Bad: Transfer everything, then filter
index=web | search status=200 | stats count BY host
```

---

## Search Modes

| Mode | Behavior | Use When |
|------|----------|----------|
| **Fast** | Skip field extraction, use indexed fields only | Large-scale counts, dashboards |
| **Smart** | Auto-detect based on commands | Default |
| **Verbose** | Extract all fields, return all events | Debugging, exploration |

### Fast Mode Limitations

- Only indexed fields available
- No field extraction from _raw
- Use with `tstats` for best performance

---

## Subsearch Execution

Subsearches `[...]` execute **first, separately**:

```spl
| Main search waits for subsearch
index=alerts [search index=inventory | return host]
           ↑
           └── Executes first, returns host values
```

### Subsearch Limits (10.0 defaults)

| Limit | Value |
|-------|-------|
| `maxout` | 10,000 results |
| `maxtime` | 60 seconds |
| With join | 50,000 results |

---

## Timeline and Preview

### Timeline

- Shows event distribution before search completes
- Uses bloom filters (fast, approximate)
- May differ from final count

### Preview

- Shows partial results as search runs
- May show fewer events than final
- Approximate for transforming searches

---

## Resource Usage

| Resource | Controlled By |
|----------|---------------|
| Memory per search | `max_mem_usage_mb` (200 MB) |
| Concurrent searches | `max_searches_per_cpu` |
| Search artifacts TTL | `dispatch.ttl` (600s) |

---

## Common Mistakes

| Mistake | Impact | Fix |
|---------|--------|-----|
| Sort/head at start | Forces all data transfer | Filter first |
| Stats after stats | Redundant aggregation | Single stats call |
| Expensive regex early | CPU on indexers | Filter first, then rex |
| Large subsearch | Hits maxout | Limit subsearch results |

---

## Related Topics

- [../commands/filtering-and-selection.md](../commands/filtering-and-selection.md) - Filter efficiently
- [../performance/optimization-techniques.md](../performance/optimization-techniques.md) - Performance tips
- [../performance/limits-and-constraints.md](../performance/limits-and-constraints.md) - limits.conf
