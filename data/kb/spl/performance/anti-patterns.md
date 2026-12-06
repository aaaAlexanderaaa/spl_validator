# Anti-Patterns (Splunk 10.0)

> **Problem Solved**: What common mistakes should I avoid?
> **Source**: KR 4.2, KR 7.1

---

## Overview

Anti-patterns are common mistakes that cause:
- Slow searches
- Resource exhaustion
- Incorrect results
- Maintenance headaches

---

## Anti-Pattern 1: Late Filtering

### ❌ Bad

```spl
index=web 
| where status >= 500
| stats count BY host
```

### ✅ Good

```spl
index=web status>=500
| stats count BY host
```

### Why It Matters

- `search` uses index (bloom filters)
- `where` evaluates every event
- Difference: seconds vs minutes

---

## Anti-Pattern 2: Unnecessary Fields

### ❌ Bad

```spl
index=web 
| stats count BY host
| table *
```

### ✅ Good

```spl
index=web 
| fields host
| stats count BY host
```

### Why It Matters

- All fields transferred from indexers
- Wastes network and memory
- Use `fields` early to reduce

---

## Anti-Pattern 3: Join Instead of Lookup

### ❌ Bad

```spl
index=web 
| join user 
    [search index=hr 
    | table user, department]
```

### ✅ Good

```spl
index=web 
| lookup user_info.csv user OUTPUT department
```

### Why It Matters

- join: loads subsearch to memory, limited to 50K
- lookup: streaming, much faster
- Use join only when lookup isn't possible

---

## Anti-Pattern 4: transaction for Simple Duration

### ❌ Bad

```spl
index=web 
| transaction session_id
| stats avg(duration)
```

### ✅ Good

```spl
index=web 
| stats min(_time) as start, max(_time) as end BY session_id
| eval duration = end - start
| stats avg(duration)
```

### Why It Matters

- transaction: loads all events to memory
- stats: aggregates inline
- Only use transaction when you need full event details

---

## Anti-Pattern 5: Unbounded Subsearch

### ❌ Bad

```spl
index=main 
    [search index=reference | return src_ip]
```

### ✅ Good

```spl
index=main 
    [search index=reference 
    | head 100 
    | return src_ip]
```

### Why It Matters

- Default maxout: 10,000
- Silently truncates results
- Use explicit limits

---

## Anti-Pattern 6: stats After stats

### ❌ Bad

```spl
index=web 
| stats count BY status
| stats count as unique_statuses
```

### ✅ Good

```spl
index=web 
| stats dc(status) as unique_statuses, count
```

### Why It Matters

- Two passes over data
- Second stats unnecessary
- Combine into single aggregation

---

## Anti-Pattern 7: Expensive Regex Early

### ❌ Bad

```spl
index=web 
| rex "complex-(?<field>pattern)-extraction"
| where status=200
```

### ✅ Good

```spl
index=web status=200
| rex "complex-(?<field>pattern)-extraction"
```

### Why It Matters

- rex runs on every event
- Filter first, then extract
- Saves CPU

---

## Anti-Pattern 8: sort | head Separately

### ❌ Bad

```spl
index=web 
| sort - bytes
| head 10
```

### ✅ Good

```spl
index=web 
| sort 10 - bytes
```

### Why It Matters

- First pattern: sort everything, then limit
- Second pattern: sort with built-in limit
- Huge memory difference

---

## Anti-Pattern 9: Wildcard in Middle

### ❌ Bad

```spl
index=web *error*
```

### ✅ Good

```spl
index=web error
```

### Why It Matters

- `*error*` can't use index efficiently
- `error` uses bloom filters
- Lead with specific terms

---

## Anti-Pattern 10: No Time Constraint

### ❌ Bad

```spl
index=web status=500
| stats count
```

### ✅ Good

```spl
index=web status=500 earliest=-24h
| stats count
```

### Why It Matters

- Scans all historical data
- Always specify time range
- Dashboard defaults may be "All Time"

---

## Anti-Pattern 11: Using eval for Simple Transform

### ❌ Bad

```spl
| eval field = lower(field)
| eval count = count * 2
| eval new_field = field1 . field2
```

### ✅ Good

```spl
| eval field = lower(field),
       count = count * 2,
       new_field = field1 . field2
```

### Why It Matters

- Multiple eval = multiple passes
- Single eval with commas = one pass

---

## Anti-Pattern 12: Hardcoded Dashboard Times

### ❌ Bad

```spl
index=web earliest="01/01/2026:00:00:00"
```

### ✅ Good

```spl
index=web earliest=$time.earliest$ latest=$time.latest$
```

### Why It Matters

- Hardcoded = breaks when time passes
- Use tokens for flexibility

---

## Quick Reference

| Anti-Pattern | Fix |
|--------------|-----|
| Late filtering | Filter in search line |
| Extra fields | Add `fields` early |
| Join for lookups | Use lookup command |
| Transaction for duration | Use stats min/max |
| Unbounded subsearch | Add head/return limit |
| Multiple stats | Combine aggregations |
| Early regex | Filter first |
| Separate sort/head | Use sort N |
| Middle wildcards | Use leading terms |
| No time range | Always specify |

---

## Related Topics

- [optimization-techniques.md](optimization-techniques.md) - What to do instead
- [limits-and-constraints.md](limits-and-constraints.md) - System limits
- [../troubleshooting/common-errors.md](../troubleshooting/common-errors.md) - Error results
