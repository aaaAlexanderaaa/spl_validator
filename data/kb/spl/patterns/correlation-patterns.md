# Correlation Patterns (Splunk 10.0)

> **Problem Solved**: How do I correlate events across sources and time?
> **Source**: KR 1.2

---

## Overview

Correlation patterns connect related events that:
- Come from different sources
- Occur at different times
- Share common fields

---

## Pattern 1: Session Correlation with transaction

Group events by session/transaction ID:

```spl
index=web 
| transaction session_id maxspan=30m maxpause=5m
| table session_id, duration, eventcount, _time
```

### Options

| Option | Description |
|--------|-------------|
| `maxspan` | Maximum session duration |
| `maxpause` | Max gap between events |
| `startswith` | Pattern to start transaction |
| `endswith` | Pattern to end transaction |

### Login Session Example

```spl
index=auth 
| transaction user startswith="login" endswith="logout" maxspan=8h
| stats avg(duration) as avg_session BY user
```

---

## Pattern 2: Cross-Source Join

Match events from different indexes:

```spl
index=firewall action=blocked 
| join src_ip [
    search index=auth action=failed 
    | stats count BY src_ip
]
| table src_ip, blocked_count, failed_auth_count
```

### Alternative: stats + append

More scalable than join:

```spl
index=firewall action=blocked | stats count as blocks BY src_ip
| append [search index=auth action=failed | stats count as auths BY src_ip]
| stats sum(blocks) as blocks, sum(auths) as auths BY src_ip
```

---

## Pattern 3: Temporal Correlation

Events within time proximity:

```spl
| Event A followed by Event B within 5 minutes
index=alerts 
| eval event_type = case(
    like(message, "%login%"), "login",
    like(message, "%download%"), "download",
    1=1, "other")
| transaction user maxpause=5m
| where eventcount > 1 AND match(event_type, "login.*download")
```

### Streamstats for Time Windows

```spl
index=auth 
| sort user, _time
| streamstats window=5 count as recent_events BY user
| where recent_events >= 5
```

---

## Pattern 4: Subsearch Correlation

Find related events using subsearch:

```spl
| Find all activity from IPs that triggered alerts
index=web 
    [search index=alerts severity=high 
    | dedup src_ip 
    | return 100 src_ip]
```

### Return Options

| Syntax | Result |
|--------|--------|
| `return src_ip` | `src_ip="192.0.2.1" OR src_ip="192.0.2.2"` |
| `return $src_ip` | `192.0.2.1 192.0.2.2` (raw values) |

---

## Pattern 5: Map for Dynamic Searches

Run search for each result:

```spl
| For each user, find their latest activity
index=users status=active | dedup user
| map search="search index=activity user=$user$ | head 5"
```

### Limits

- `maxsearches=10` by default
- Heavy operation - use sparingly

---

## Pattern 6: eventstats for Context

Add global/group context to each event:

```spl
index=web 
| eventstats avg(response_time) as avg_time BY host
| eval deviation = response_time - avg_time
| where deviation > (avg_time * 2)
```

---

## Pattern 7: Union Multiple Searches

Combine results with different filters:

```spl
| multisearch
    [search index=web status>=500 | eval source_type="web_error"]
    [search index=api error=true | eval source_type="api_error"]
    [search index=db exception=* | eval source_type="db_error"]
| stats count BY source_type, _time span=1h
```

---

## Performance Comparison

| Pattern | Speed | Memory | Use When |
|---------|-------|--------|----------|
| transaction | ⚠️ Slow | High | Need full correlation |
| join | ⚠️ Slow | High | Simple key match |
| stats + append | ✅ Fast | Low | Aggregation only |
| subsearch | ⚠️ Medium | Medium | Filter main search |
| map | ❌ Slowest | High | Dynamic per-row search |
| eventstats | ⚠️ Medium | Medium | Add context to events |

---

## Common Mistakes

| Mistake | Problem | Fix |
|---------|---------|-----|
| Large transaction | Memory exhaustion | Add maxspan/maxpause |
| Join without limit | Hits maxout | Filter subsearch |
| Map with many rows | Very slow | Limit to necessary rows |
| Subsearch timeout | Incomplete results | Reduce subsearch scope |

---

## Related Topics

- [../commands/data-enrichment.md](../commands/data-enrichment.md) - join, lookup, append
- [time-series-analysis.md](time-series-analysis.md) - Time-based patterns
- [../performance/optimization-techniques.md](../performance/optimization-techniques.md) - Performance
