# Aggregation and Statistics Commands (Splunk 10.0)

> **Problem Solved**: How do I calculate statistics and aggregate data?
> **Source**: KR 1.1, KR 1.2, KR 2.2

---

## Command Overview

| Command | Best For | Type |
|---------|----------|------|
| `stats` | Aggregate calculations | Transforming |
| `chart` | Pivot tables (X-axis + split-by) | Transforming |
| `timechart` | Time-series aggregation | Transforming |
| `top`/`rare` | Most/least frequent values | Transforming |
| `eventstats` | Add stats TO each event | Streaming |
| `streamstats` | Running statistics | Streaming-Centralized |
| `tstats` | High-performance (indexed) stats | Generating/Transforming |

---

## stats

The core aggregation command.

### Syntax

```spl
| stats [allnum=<bool>] [delim="<string>"] [partitions=<num>] 
        <aggregation> ... [BY <field-list>]
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `allnum` | false | Only compute if all values numeric |
| `delim` | space | Delimiter for list/values |
| `partitions` | 1 | Parallel reduction threads |

### Common Aggregation Functions

| Function | Description | Null Handling |
|----------|-------------|---------------|
| `count` | Count events | Ignores nulls |
| `count(field)` | Count non-null values | - |
| `dc(field)` | Distinct count | Ignores nulls |
| `sum(field)` | Total | Ignores nulls |
| `avg(field)` | Average | Ignores nulls |
| `min(field)`/`max(field)` | Min/Max | Ignores nulls |
| `values(field)` | Unique values (MV) | Ignores nulls |
| `list(field)` | All values (MV) | Ignores nulls |
| `first(field)`/`last(field)` | First/last seen | By processing order |
| `earliest(field)`/`latest(field)` | By _time | Uses timestamps |

### Patterns

```spl
| Count and sum by source
... | stats count, sum(bytes) as total_bytes BY source

| Multiple aggregations with rename
... | stats avg(latency) as avg_latency, 
          max(latency) as max_latency,
          perc95(latency) as p95_latency 
          BY host

| Get distinct users per hour
... | bin _time span=1h | stats dc(user) BY _time
```

---

## chart vs timechart

### Comparison

| Feature | `chart` | `timechart` |
|---------|---------|-------------|
| X-axis | Any field (OVER) | Always _time |
| Time buckets | Manual with bin | Automatic (span) |
| Use case | Pivot tables | Time series |

### chart Syntax

```spl
| chart [limit=<int>] [useother=<bool>] 
        <agg-function> [OVER <row-field>] [BY <column-field>]
```

```spl
| Bytes by source, split by status
... | chart sum(bytes) OVER source BY status
```

### timechart Syntax

```spl
| timechart [span=<time-span>] [bins=<int>] [limit=<int>] 
            [useother=<bool>] [partial=<bool>] [cont=<bool>]
            <agg-function> [BY <split-by-field>]
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `span` | auto | Time bucket (1m, 1h, 1d) |
| `bins` | - | Target bucket count |
| `limit` | 10 | Max series |
| `useother` | true | Combine overflow in OTHER |
| `cont` | true | Fill gaps with 0 |
| `partial` | true | Include partial periods |

```spl
| Count per hour, split by status
... | timechart span=1h count BY status

| Average latency with 15-minute buckets
... | timechart span=15m avg(latency)
```

---

## top and rare

Find most/least frequent values.

### Syntax

```spl
| top [<N>] <field-list> [BY <field>] 
      [countfield=<str>] [percentfield=<str>] 
      [showperc=<bool>] [showcount=<bool>]

| rare [<N>] <field-list> [BY <field>] ...
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `<N>` | 10 | Number of results |
| `countfield` | count | Count field name |
| `percentfield` | percent | Percent field name |
| `showperc` | true | Show percentage |
| `showcount` | true | Show count |

```spl
| Top 20 source IPs
... | top 20 src_ip

| Most frequent errors per host
... | top 5 error BY host

| Rare users (potential anomalies)
... | rare limit=10 user
```

---

## eventstats vs streamstats

### Key Difference

| Feature | `eventstats` | `streamstats` |
|---------|--------------|---------------|
| Calculation | All events first | Running as events arrive |
| Use case | Compare to global stat | Running totals, trends |
| Speed | Slower (2 passes) | Single pass |

### eventstats

Add aggregate values to **each** event (like stats, but keeps events).

```spl
| eventstats [allnum=<bool>] <agg-function> [BY <field-list>]
```

```spl
| Add global average to each event for comparison
... | eventstats avg(latency) as avg_latency
    | eval deviation = latency - avg_latency
```

### streamstats

Running statistics as events stream through.

```spl
| streamstats [current=<bool>] [window=<int>] [time_window=<span>]
              [global=<bool>] [reset_on_change=<bool>]
              <agg-function> [BY <field-list>]
```

| Option | Default | Description |
|--------|---------|-------------|
| `current` | true | Include current event |
| `window` | 0 (all) | Event window size |
| `time_window` | - | Time-based window |
| `global` | true | Global vs per-group |

```spl
| Running count
... | streamstats count as running_count

| 5-minute rolling average
... | streamstats time_window=5m avg(latency) as rolling_avg

| Running sum per user
... | streamstats sum(bytes) as user_total BY user
```

---

## tstats

High-performance aggregation using indexed fields (TSIDX).

### Syntax

```spl
| tstats [prestats=<bool>] [summariesonly=<bool>] 
         <agg-function> FROM <datamodel> 
         [WHERE <conditions>] [BY <field-list>]
```

### When to Use

| Scenario | Use `tstats` |
|----------|--------------|
| Data model exists | ✅ Yes |
| Need speed | ✅ Yes (10-100x faster) |
| Raw field extraction | ❌ No (use stats) |
| Complex eval | ❌ No |

```spl
| Fast count from Network Traffic data model
| tstats count FROM datamodel=Network_Traffic BY src_ip

| With filtering
| tstats sum(bytes) FROM datamodel=Web WHERE status=200 BY host
```

---

## Decision Flowchart

```
Need to aggregate data?
    │
    ├─ Time-series visualization?
    │       └─ Use: timechart
    │
    ├─ Pivot table (two dimensions)?
    │       └─ Use: chart
    │
    ├─ Simple aggregation?
    │       └─ Use: stats
    │
    ├─ Add stats to each event?
    │       └─ Use: eventstats
    │
    ├─ Running/cumulative stats?
    │       └─ Use: streamstats
    │
    ├─ Data model available & speed critical?
    │       └─ Use: tstats
    │
    └─ Most/least common values?
            └─ Use: top/rare
```

---

## Common Mistakes

| Mistake | Problem | Fix |
|---------|---------|-----|
| stats without BY | Single row result | Add `BY field` |
| timechart limit=0 | Too many series, slow | Use reasonable limit |
| eventstats on large data | Memory issues | Use subsearch or summary |
| first/last confusion | Order-dependent | Use earliest/latest for time |

---

## Related Topics

- [filtering-and-selection.md](filtering-and-selection.md) - Filter before aggregating
- [../functions/stats-aggregations.md](../functions/stats-aggregations.md) - All aggregation functions
- [../performance/optimization-techniques.md](../performance/optimization-techniques.md) - tstats patterns
