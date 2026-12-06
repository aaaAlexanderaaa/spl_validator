# Filtering and Selection Commands (Splunk 10.0)

> **Problem Solved**: How do I filter events to work with only the data I need?
> **Source**: KR 1.1, KR 1.2, KR 1.3

---

## Command Overview

| Command | Best For | Type |
|---------|----------|------|
| `search` | Initial event retrieval, keyword matching | Streaming |
| `where` | Complex field comparisons, eval expressions | Streaming-Distributable |
| `dedup` | Removing duplicate events | Streaming |
| `head`/`tail` | First/last N events | Streaming-Centralized |

---

## search vs where

### Key Differences

| Feature | `search` | `where` |
|---------|----------|---------|
| **Wildcards** | `*` supported | Use `like()` function |
| **Field comparison** | `field=value` (literal) | `field1=field2` (works!) |
| **Case sensitivity** | Case-insensitive by default | Case-sensitive |
| **Null handling** | Matches null | Evaluates to false |
| **Performance** | Faster (bloom filters) | Slower (evaluation) |

### When to Use Each

- Use `search` for:
  - Initial filtering (leverages index)
  - Keyword searches
  - Simple `field=value` matches

```spl
index=web status=200 error
```

- Use `where` for:
  - Comparing two fields
  - Complex boolean logic
  - Regex matching with `match()`

```spl
index=web
| where latency > avg_latency
```

### search Syntax

```spl
search [<boolean-expression>] [<field>=<value>] [<keywords>]
```

**Boolean Precedence**: `()` > `NOT` > `OR` > `AND` > `XOR`

**Wildcards**:
- `*` - Any characters: `error*`, `*timeout*`
- Available in field values only

### where Syntax

```spl
| where <eval-expression>
```

**Operators**: `AND`, `OR`, `NOT`, `XOR` (case-insensitive; uppercase is recommended for readability)

**Pattern Functions**:
| Function | Usage | Wildcards |
|----------|-------|-----------|
| `like(field, pattern)` | SQL-style | `%` (any), `_` (one) |
| `match(field, regex)` | Regex | Full regex |
| `cidrmatch(cidr, ip)` | IP range | CIDR notation |

```spl
| where like(user, "admin%") AND match(host, "web\d+")
```

---

## dedup

Remove duplicate events based on field values.

### Syntax

```spl
| dedup [<N>] <field-list> [keepevents=<bool>] [keepempty=<bool>]
       [consecutive=<bool>] [sortby <sort-clause>]
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `<N>` | 1 | Keep first N occurrences |
| `keepevents` | false | Null duplicate fields instead of drop |
| `keepempty` | false | Keep events with null dedup fields |
| `consecutive` | false | Only adjacent duplicates |
| `sortby` | - | Sort before dedup (`-field` = desc) |

### Patterns

```spl
| Keep only latest per user (requires sort first)
... | sort - _time | dedup user

| Keep 3 most recent per source
... | sort - _time | dedup 3 source

| Remove consecutive duplicates only (log deduplication)
... | dedup consecutive=true message

| Dedup but keep all fields visible
... | dedup user keepevents=true
```

### Common Mistakes

| Mistake | Problem | Fix |
|---------|---------|-----|
| Dedup without sort | Gets random event | Add `sort - _time` before |
| Large N value | Memory issues | Keep N small or use stats |
| Using for aggregation | Wrong tool | Use `stats dc(field)` instead |

---

## head and tail

Return first (head) or last (tail) N events.

### Syntax

```spl
| head [<N>] [limit=<N>] [keeplast=<bool>] [null=<bool>]
| tail [<N>] [limit=<N>]
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `<N>` or `limit=` | 10 | Number of events |
| `keeplast` (head only) | false | Keep last event before limit hit |
| `null` (head only) | false | Include null time spans |

### Performance Note

> **⚠️ head/tail are centralized streaming commands**
> 
> They force all data to the search head before filtering. For large datasets, push filtering earlier in the pipeline with `search` or `where`.

### Patterns

```spl
| First 100 events
... | head 100

| Last 50 events (reverses sort internally)
... | tail 50

| Sample preview during development
... | head 10 | table *
```

---

## Decision Flowchart

```
Need to filter events?
    │
    ├─ Initial filter (leverages index)?
    │       └─ Use: search
    │
    ├─ Compare two fields?
    │       └─ Use: where
    │
    ├─ Complex expression/regex?
    │       └─ Use: where + like()/match()
    │
    ├─ Remove duplicates?
    │       └─ Use: dedup (sort first!)
    │
    └─ Limit result count?
            └─ Use: head/tail
```

---

## Performance Tips

1. **Filter early**: Place `search` terms at the start
2. **Use search over where**: For simple comparisons (uses index)
3. **Limit fields early**: `| fields field1, field2` reduces memory
4. **Sort before dedup**: Otherwise you get arbitrary events
5. **Avoid tail on large data**: Forces full result materialization

---

## Related Topics

- [aggregation-and-statistics.md](aggregation-and-statistics.md) - For counting/grouping
- [data-enrichment.md](data-enrichment.md) - For lookup-based filtering
- [../performance/optimization-techniques.md](../performance/optimization-techniques.md) - Search optimization
