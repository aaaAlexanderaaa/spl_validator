# Stats Aggregation Functions (Splunk 10.0)

> **Problem Solved**: What aggregation functions can I use in stats commands?
> **Source**: KR 2.2

---

## Overview

Aggregation functions work in:
- `stats` / `eventstats` / `streamstats`
- `chart` / `timechart`
- `top` / `rare`
- `tstats`

---

## Count and Distinct

| Function | Description | Null Handling |
|----------|-------------|---------------|
| `count` | Count all events | Includes events with nulls |
| `count(field)` | Count non-null values | Excludes nulls |
| `dc(field)` | Distinct count | Excludes nulls |
| `estdc(field)` | Estimated distinct count (faster) | Excludes nulls |
| `estdc_error(field)` | Error rate of estdc | - |

### Examples

```spl
| stats count, count(user) as users_present, dc(user) as unique_users
```

### count vs count(field)

| Syntax | Behavior |
|--------|----------|
| `count` | Counts all events |
| `count(field)` | Counts events where field is non-null |
| `dc(field)` | Counts unique non-null values |

---

## Sum and Average

| Function | Description | Null Handling |
|----------|-------------|---------------|
| `sum(field)` | Total of values | Ignores nulls |
| `avg(field)` | Average (mean) | Ignores nulls |
| `mean(field)` | Alias for avg | Ignores nulls |
| `range(field)` | max - min | Ignores nulls |

```spl
| stats sum(bytes) as total_bytes, avg(latency) as avg_latency BY host
```

---

## Min and Max

| Function | Description | Null Handling |
|----------|-------------|---------------|
| `min(field)` | Minimum value | Ignores nulls |
| `max(field)` | Maximum value | Ignores nulls |

### String Comparison

min/max work on strings (lexicographic order):

```spl
| stats min(status) as first_status, max(status) as last_status
```

---

## Percentiles

| Function | Description |
|----------|-------------|
| `perc<N>(field)` | Nth percentile (approximate) |
| `p<N>(field)` | Alias for perc |
| `exactperc<N>(field)` | Nth percentile (exact, slower) |
| `upperperc<N>(field)` | Upper percentile bound |
| `median(field)` | Median (50th percentile) |

### Common Percentiles

```spl
| stats perc50(latency) as p50,
        perc90(latency) as p90,
        perc95(latency) as p95,
        perc99(latency) as p99
        BY service
```

### perc vs exactperc

| Function | Speed | Memory | Accuracy |
|----------|-------|--------|----------|
| `perc<N>` | Fast | Low | Approximate |
| `exactperc<N>` | Slow | High | Exact |

---

## First, Last, Earliest, Latest

| Function | Description | Order Based On |
|----------|-------------|----------------|
| `first(field)` | First value seen | Processing order |
| `last(field)` | Last value seen | Processing order |
| `earliest(field)` | Earliest by _time | _time field |
| `latest(field)` | Latest by _time | _time field |
| `earliest_time(field)` | Earliest _time value | _time field |
| `latest_time(field)` | Latest _time value | _time field |

### first/last vs earliest/latest

| Use Case | Function |
|----------|----------|
| Time-based ordering | `earliest` / `latest` |
| Processing order | `first` / `last` |
| Get the timestamp | `earliest_time` / `latest_time` |

```spl
| stats earliest(status) as first_status,
        latest(status) as last_status,
        earliest_time(_time) as start_time,
        latest_time(_time) as end_time
        BY session_id
```

---

## List and Values

| Function | Description | Deduplication |
|----------|-------------|---------------|
| `values(field)` | Unique values (MV) | Yes (sorted) |
| `list(field)` | All values (MV) | No |

### Options

Both support `delim` parameter in stats command:

```spl
| stats values(user) as users, list(action) as actions BY session
| stats delim="," values(tag) as tags
```

### Difference

| Function | Duplicates | Order |
|----------|------------|-------|
| `values` | Removed | Alphabetically sorted |
| `list` | Kept | Processing order |

---

## Variance and Standard Deviation

| Function | Description | Population vs Sample |
|----------|-------------|---------------------|
| `stdev(field)` | Standard deviation | Sample |
| `stdevp(field)` | Population std dev | Population |
| `var(field)` | Variance | Sample |
| `varp(field)` | Population variance | Population |

```spl
| stats avg(latency) as mean, stdev(latency) as std BY host
| eval upper_bound = mean + (2 * std)
```

---

## Rate

| Function | Description |
|----------|-------------|
| `rate(field)` | Per-second rate of change |
| `rate_avg(field)` | Average rate |
| `rate_sum(field)` | Sum of rates |

Used primarily with metrics data.

---

## Sparkline

| Function | Description |
|----------|-------------|
| `sparkline(agg, span)` | Inline time chart |

```spl
| stats sparkline(count, 1h) as hourly_trend BY host
```

---

## Summary Table

| Category | Functions |
|----------|-----------|
| **Count** | count, dc, estdc |
| **Sum/Avg** | sum, avg, mean, range |
| **Min/Max** | min, max |
| **Percentile** | perc\<N\>, exactperc\<N\>, median |
| **Order** | first, last, earliest, latest |
| **List** | values, list |
| **Variance** | stdev, stdevp, var, varp |

---

## Common Mistakes

| Mistake | Problem | Fix |
|---------|---------|-----|
| `count(*)` | Invalid syntax | Use `count` (no parentheses) |
| first/last for time | Random order | Use earliest/latest |
| dc on large data | Slow | Use estdc |
| values with huge cardinality | Memory | Limit with limit= or filter |

---

## Related Topics

- [../commands/aggregation-and-statistics.md](../commands/aggregation-and-statistics.md) - stats command
- [eval-functions.md](eval-functions.md) - Calculate before aggregating
- [multivalue-functions.md](multivalue-functions.md) - Process list/values output
