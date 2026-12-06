# Data Enrichment Commands (Splunk 10.0)

> **Problem Solved**: How do I combine data from multiple sources or lookups?
> **Source**: KR 1.1, KR 1.2, KR 4.1

---

## Command Overview

| Command | Best For | Type |
|---------|----------|------|
| `lookup` | Enrich events from lookup table | Streaming-Distributable |
| `join` | SQL-style join with subsearch | Dataset |
| `selfjoin` | Join results with itself | Dataset |
| `append` | Concatenate subsearch results | Dataset |
| `appendcols` | Add columns from subsearch | Dataset |
| `union` | Merge multiple datasets | Dataset |
| `set` | Set operations (union/diff/intersect) | Dataset |
| `transaction` | Group related events | Transforming |

---

## lookup

Enrich events by matching fields to a lookup table.

### Syntax

```spl
| lookup [local=<bool>] <lookup-name> <lookup-field> [AS <event-field>] ...
         [OUTPUT | OUTPUTNEW <out-field> [AS <alias>] ...]
```

### Options

| Option | Description |
|--------|-------------|
| `local` | Use local lookup only |
| `OUTPUT` | Overwrite existing fields |
| `OUTPUTNEW` | Only add if field doesn't exist |

### Patterns

```spl
| Simple lookup (auto-match field name)
... | lookup users_lookup username

| Map event field to lookup field
... | lookup asset_lookup ip AS src_ip OUTPUT asset_name, owner

| Add fields only if missing
... | lookup geo_lookup ip OUTPUTNEW city, country
```

### Performance Tips

- Lookups are **streaming** - very efficient
- Large lookups (>10MB) may slow searches
- Use `inputlookup` to pre-filter before joining

---

## join

SQL-style join between main search and subsearch.

### Syntax

```spl
| join [type=inner|left|outer] [usetime=<bool>] [earlier=<bool>] 
       [max=<int>] [overwrite=<bool>] <field-list> [subsearch]
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `type` | inner | Join type (left=outer) |
| `usetime` | true | Time-based matching |
| `earlier` | true | Match earlier subsearch events |
| `max` | 1 | Max matches per event (0=unlimited) |
| `overwrite` | true | Overwrite existing fields |

### Join Types

| Type | Returns |
|------|---------|
| `inner` | Only matching events from both |
| `left`/`outer` | All from main + matching from sub |

```spl
| Inner join on user field
... | join user [search index=hr | table user, department]

| Left join (keep all main events)
... | join type=left user [search index=hr | table user, manager]

| Multiple match join
... | join max=0 session_id [search index=logs | table session_id, action]
```

### ⚠️ Join Limitations

| Limit | Default | Notes |
|-------|---------|-------|
| Subsearch maxout | 50,000 | Per limits.conf |
| Subsearch maxtime | 60s | - |
| Memory | High | Loads subsearch to memory |

> **Best Practice**: Prefer `lookup` or `stats` over `join` when possible.

---

## append

Concatenate subsearch results to main search.

### Syntax

```spl
| append [extendtimerange=<bool>] [maxtime=<int>] [maxout=<int>] [subsearch]
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `extendtimerange` | false | Extend main search time range |
| `maxtime` | 60 | Max seconds for subsearch |
| `maxout` | 50,000 | Max results from subsearch |

> Note: Splunk’s Search Reference (10.0) documents `extendtimerange`, `maxtime`, and `maxout`. This repo’s `official_conf/searchbnf.conf` (10.0.1) also lists an undocumented `timeout=<int>` option; treat it as implementation-specific/undocumented.

```spl
| Combine current and historical data
index=current | append [search index=historical]

| Add summary row
... | stats sum(bytes) as total BY host
    | append [| stats sum(bytes) as total | eval host="TOTAL"]
```

---

## appendcols

Add columns from subsearch to main search (matches by row position).

```spl
| appendcols [override=<bool>] [subsearch]
```

```spl
| Add global stats as columns
... | appendcols [| stats avg(latency) as global_avg, max(latency) as global_max]
```

> **Warning**: Row matching is positional, not by field values!

---

## transaction

Group related events into transactions.

### Syntax

```spl
| transaction [<field-list>] [connected=<bool>] 
              [startswith=<expr>] [endswith=<expr>]
              [maxspan=<span>] [maxpause=<span>] [maxevents=<int>]
              [keeporphans=<bool>] [mvlist=<bool>] [delim=<str>]
```

### Key Options

| Option | Default | Description |
|--------|---------|-------------|
| `startswith` | - | Pattern to start transaction |
| `endswith` | - | Pattern to end transaction |
| `maxspan` | unlimited | Max transaction duration |
| `maxpause` | unlimited | Max gap between events |
| `maxevents` | 1000 | Max events per transaction |
| `keeporphans` | false | Keep single-event transactions |
| `mvlist` | false | Create multivalue fields |

### Added Fields

| Field | Description |
|-------|-------------|
| `duration` | Transaction duration (seconds) |
| `eventcount` | Number of events |

### Patterns

```spl
| Group by session ID with 30-minute timeout
... | transaction session_id maxpause=30m

| Login to logout transactions
... | transaction user startswith="login" endswith="logout" maxspan=8h

| Track request-response pairs
... | transaction request_id maxevents=2
```

### Performance Warning

> **⚠️ Transaction is expensive!**
> - Loads all matching events into memory
> - Consider `stats` + `earliest`/`latest` for simple duration calculations

---

## union

Merge results from multiple datasets into one.

> **Problem Solved**: "I need to combine results from multiple data sources"

### Syntax

```spl
| union [<subsearch-options>] <dataset> [<dataset>...]
```

### Dataset Types

| Type | Syntax | Description |
|------|--------|-------------|
| Subsearch | `[search ...]` | Inline search |
| Data Model | `datamodel:"name"` | Data model dataset |
| Saved Search | `savedsearch:"name"` | Saved search results |
| Lookup | `inputlookup:"name"` | Lookup table |

### Examples

**Merge events from multiple indexes:**
```spl
| union [search index=a | eval type="foo"] [search index=b | eval type="bar"]
```

**Append tabular results:**
```spl
... | chart count by category1 | union [search error | chart count by category2]
```

**Use data model:**
```spl
| union datamodel:"internal_server.splunkdaccess" [search index=a]
```

### union vs append

| Feature | union | append |
|---------|-------|--------|
| Multiple datasets | ✅ Any number | One subsearch |
| Named datasets | ✅ datamodel, savedsearch | ❌ |
| Subsearch options | ✅ Shared | ✅ Per-subsearch |

---

## set

Perform set operations (union, diff, intersect) on two subsearches.

> **Problem Solved**: "I need set operations (union/diff/intersect) between datasets"

### Syntax

```spl
| set (union|diff|intersect) [subsearch1] [subsearch2]
```

### Operations

| Operation | Returns |
|-----------|---------|
| `union` | All rows from both subsearches |
| `intersect` | Only rows appearing in both |
| `diff` | Rows in first but not in second (asymmetric) |

### Examples

**Find URLs with both 404 and 303 errors:**
```spl
| set intersect [search 404 | fields url] [search 303 | fields url]
```

**Find URLs with 404 but not 303:**
```spl
| set diff [search 404 | fields url] [search 303 | fields url]
```

**Combine results from two searches:**
```spl
| set union [search source=a | fields host] [search source=b | fields host]
```

> [!NOTE]
> The `set` command requires exactly two subsearches.

---

## selfjoin

Join results with itself based on a field.

> **Problem Solved**: "I need to correlate events with each other by a common field"

### Syntax

```spl
| selfjoin [overwrite=<bool>] [max=<int>] [keepsingle=<bool>] <field-list>
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `overwrite` | `true` | Overwrite fields from matched results |
| `max` | `1` | Max matches per event (0=unlimited) |
| `keepsingle` | `false` | Keep events with no matches |

### Examples

**Join on ID field:**
```spl
... | selfjoin id
```

**Keep unmatched events:**
```spl
... | selfjoin keepsingle=t session_id
```

---

## Comparison: lookup vs join vs append

| Feature | lookup | join | append |
|---------|--------|------|--------|
| **Use case** | Enrich from file | Combine searches | Stack results |
| **Performance** | ✅ Fast | ❌ Slow | ⚠️ Medium |
| **Result structure** | Same rows | Same rows + cols | More rows |
| **Memory** | Low | High | Medium |
| **Limits** | File size | 50,000 rows | 10,000 rows |

---

## Decision Flowchart

```
Need to combine data?
    │
    ├─ Enrich from static file?
    │       └─ Use: lookup
    │
    ├─ Match fields across searches?
    │       └─ Use: join (or lookup if possible)
    │
    ├─ Stack results from multiple searches?
    │       └─ Use: append
    │
    ├─ Add columns from another search?
    │       └─ Use: appendcols
    │
    └─ Group related events by time/field?
            └─ Use: transaction (or stats for simple cases)
```

---

## Common Mistakes

| Mistake | Problem | Fix |
|---------|---------|-----|
| Join hitting maxout | Truncated results | Filter subsearch, increase limit |
| Transaction on huge data | Timeout/memory | Add maxspan, maxevents |
| Using join for lookups | Slow | Use lookup command |
| append losing time range | Subsearch uses own time | `extendtimerange=true` |

---

## Related Topics

- [filtering-and-selection.md](filtering-and-selection.md) - Filter before enriching
- [aggregation-and-statistics.md](aggregation-and-statistics.md) - Alternative to transaction
- [../performance/limits-and-constraints.md](../performance/limits-and-constraints.md) - Subsearch limits
