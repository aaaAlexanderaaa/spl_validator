# Optimization Techniques (Splunk 10.0)

> **Problem Solved**: How do I make my searches faster?
> **Source**: KR 4.2

---

## Optimization Principles

| Priority | Technique | Impact |
|----------|-----------|--------|
| 1 | Reduce time range | High |
| 2 | Filter early with indexed fields | High |
| 3 | Use tstats with data models | Very High |
| 4 | Limit returned fields | Medium |
| 5 | Choose efficient commands | Medium |

---

## Technique 1: Filter Early

### Use Indexed Fields First

Indexed fields use bloom filters - very fast:

```spl
| Fast: Indexed field filtering
index=web sourcetype=access_combined status=200

| Slower: Field extraction then filter
index=web sourcetype=access_combined | where status=200
```

### Common Indexed Fields

- `index`, `host`, `source`, `sourcetype`
- `_time` (time range)
- Fields indexed at index-time

---

## Technique 2: Use tstats

tstats is 10-100x faster than stats for Data Model fields:

### Standard stats

```spl
index=web 
| stats count BY host, status
```

### Optimized tstats

```spl
| tstats count FROM datamodel=Web 
  WHERE Web.status=200 
  BY Web.host
```

### When to Use tstats

| Scenario | Use tstats? |
|----------|-------------|
| Data Model accelerated | ✅ Yes |
| Summary indexing exists | ✅ Yes |
| Raw event analysis needed | ❌ No |
| Complex eval required | ❌ No |

---

## Technique 3: Limit Fields Early

### fields Command

```spl
| Remove unnecessary fields early
index=web 
| fields _time, host, status, bytes
| stats sum(bytes) BY host
```

### Distributable Performance

`fields` runs on indexers - reduces data transfer:

```spl
| 1GB raw → 10MB after fields → transfer to search head
index=web | fields host, status | stats count BY host
```

---

## Technique 4: Use Search Modes

| Mode | Speed | Use When |
|------|-------|----------|
| Fast | ✅ Fastest | Counts, simple stats |
| Smart | ⚠️ Auto | General use |
| Verbose | ❌ Slowest | Debugging, exploration |

### Fast Mode Limitations

- Only indexed fields
- No field extraction
- Limited to certain commands

---

## Technique 5: Optimize Commands

### Efficient Alternatives

| Slow Pattern | Fast Alternative |
|--------------|------------------|
| `sort | head` | `sort limit=N` |
| `stats | where` | Filter before stats |
| `join` | `lookup` or `stats` |
| `transaction` | `stats` with earliest/latest |

### Transaction → Stats

```spl
| Slow: transaction
... | transaction session_id
    | stats avg(duration) BY session_id

| Fast: stats alternative
... | stats min(_time) as start, max(_time) as end BY session_id
    | eval duration = end - start
    | stats avg(duration)
```

---

## Technique 6: Summary Indexing

Pre-calculate frequently used aggregations:

### Collect to Summary Index

```spl
| Scheduled search (runs hourly)
index=web 
| stats count, sum(bytes) BY host, status
| collect index=summary marker="search=hourly_web_stats"
```

### Query Summary Data

```spl
| Fast query of pre-calculated data
index=summary marker="search=hourly_web_stats"
| timechart sum(count) BY host
```

---

## Technique 7: Report Acceleration

Enable acceleration for saved reports:

1. Save report
2. Edit → Acceleration → Enable
3. Set summary range

### Accelerated vs Non-Accelerated

| Type | First Run | Subsequent |
|------|-----------|------------|
| Normal | Full scan | Full scan |
| Accelerated | Full scan | Cached results |

---

## Technique 8: Parallel Search

### multisearch

```spl
| Parallel execution
| multisearch
    [search index=web status>=500]
    [search index=api error=true]
| stats count BY source
```

### redistribute

For large transforming searches:

```spl
index=large_data
| redistribute
| stats count BY field
```

---

## Search Performance Metrics

### Job Inspector

Key metrics to watch:

| Metric | Good | Bad |
|--------|------|-----|
| Time to complete | Seconds | Minutes |
| Event count | Matches expectation | Much higher |
| Scanned events | ≈ matched events | >> matched |
| Memory usage | < 200 MB | Approaching limit |

### Enable Debug

```spl
index=web | stats count | eval _debug=1
```

---

## Common Optimizations by Scenario

### Dashboard Performance

```spl
| Use tstats for panels
| Set appropriate time range
| Cache with report acceleration
```

### Alert Performance

```spl
| Minimize search scope
| Use indexed fields
| Pre-filter with savedsearch
```

### Large Dataset Analysis

```spl
| Sample data: | head 10000
| Aggregate early
| Use summary indexing
```

---

## Related Topics

- [limits-and-constraints.md](limits-and-constraints.md) - System limits
- [anti-patterns.md](anti-patterns.md) - What to avoid
- [../fundamentals/search-execution-model.md](../fundamentals/search-execution-model.md) - How searches run
