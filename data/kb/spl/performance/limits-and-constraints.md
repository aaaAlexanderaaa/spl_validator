# Limits and Constraints (Splunk 10.0)

> **Problem Solved**: My search hits limits - what are the defaults and how do I tune?
> **Source**: KR 4.1, limits_conf_defaults.md

---

## Overview

Key limits are configured in `limits.conf`:
- Location: `$SPLUNK_HOME/etc/system/default/limits.conf`
- Override: `$SPLUNK_HOME/etc/system/local/limits.conf`

> **Never modify default files**. Create/edit in `local` instead.

---

## Search Concurrency

### [search] Stanza

| Setting | Default | Description |
|---------|---------|-------------|
| `max_searches_per_cpu` | 1 | Concurrent searches per CPU |
| `base_max_searches` | 6 | Base concurrent searches |

**Formula**: `total_concurrent = base + (cpus × max_searches_per_cpu)`

Example (16 CPU): 6 + (16 × 1) = **22 concurrent searches**

---

## Memory Limits

### [default] Stanza

| Setting | Default | Description |
|---------|---------|-------------|
| `max_mem_usage_mb` | 200 | Default max memory usage (MB) used by search processors/commands unless overridden |

### [mvexpand] Stanza

| Setting | Default | Description |
|---------|---------|-------------|
| `max_mem_usage_mb` | 500 | Memory for mvexpand |

---

## Subsearch Limits

### [subsearch] Stanza

| Setting | Default | Description |
|---------|---------|-------------|
| `maxout` | 10,000 | Max results returned |
| `maxtime` | 60 | Max runtime (seconds) |
| `ttl` | 300 | Result cache time |

### [join] Stanza

| Setting | Default | Description |
|---------|---------|-------------|
| `subsearch_maxout` | 50,000 | Increased for join |
| `subsearch_maxtime` | 60 | Max subsearch runtime |

---

## Result Limits

| Setting | Location | Default |
|---------|----------|---------|
| `max_count` | (global) Results storage | 500,000 |
| `maxresultrows` | [searchresults] | 50,000 |

---

## Lookup Limits

### [lookup] Stanza

| Setting | Default | Description |
|---------|---------|-------------|
| `max_memtable_bytes` | 26,214,400 | Max size of static lookup file to use an in-memory index for |
| `max_reverse_matches` | 50 | Max reverse lookup matches (search expansion) |

---

## Scheduled Search Limits

### [scheduler] Stanza

| Setting | Default | Description |
|---------|---------|-------------|
| `max_searches_perc` | 50 | % of slots for scheduled |
| `auto_summary_perc` | 50 | % for accelerations |

---

## Key-Value Extraction

### [kv] Stanza

| Setting | Default | Description |
|---------|---------|-------------|
| `maxchars` | 10,240 | Truncate _raw before KV |
| `maxcols` | 512 | Stop creating new columns after this many (non-zero) |
| `limit` | 100 | Max KV pairs per event (0 = unlimited) |
| `indexed_kv_limit` | 200 | Max KV pairs that can be extracted at index time (0 = unlimited) |

---

## Real-time Search

### (global) Real-time

| Setting | Default | Description |
|---------|---------|-------------|
| `realtime_buffer` | 10,000 | Max number of events stored for UI real-time searches (FIFO buffer) |

---

## Common Limit Issues

### "subsearch reached maxout"

Problem: Subsearch returned 10,000+ results (truncated).

Solution 1: Filter subsearch more.

```spl
index=main [search index=other | head 100 | return src_ip]
```

Solution 2: Increase limit (requires admin) in `limits.conf` (for example `[subsearch] maxout = 50000`).

### "memory limit exceeded"

Problem: stats command exceeded memory.

Solution: reduce cardinality before `stats`.

```spl
index=large 
| bin _time span=1h
| stats count BY _time, host
```

### "search concurrency"

Problem: too many concurrent searches.

Solution: stagger scheduled searches and optimize dashboards.

---

## Tuning Recommendations

| Scenario | Adjustment |
|----------|------------|
| Large joins | Increase `[join] subsearch_maxout` |
| Complex stats | Increase `[default] max_mem_usage_mb` (or reduce cardinality) |
| Many lookups | Increase `[lookup] max_memtable_bytes` |
| Dashboard load | Stagger panel searches |

---

## Checking Current Limits

```spl
| rest /services/configs/conf-limits
| search title="*"
| table title, value
```

---

## Summary Table

| Resource | Limit | Default |
|----------|-------|---------|
| Subsearch results | maxout | 10,000 |
| Subsearch with join | maxout | 50,000 |
| Stats memory | max_mem_usage_mb | 200 MB |
| Concurrent searches | base + per CPU | 6 + 1×CPU |
| Lookup memory | max_memtable_bytes | 26,214,400 bytes (~25MB) |

---

## Related Topics

- [optimization-techniques.md](optimization-techniques.md) - Work within limits
- [anti-patterns.md](anti-patterns.md) - Avoid hitting limits
- [../troubleshooting/common-errors.md](../troubleshooting/common-errors.md) - Error messages
