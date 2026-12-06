# Pipeline Semantics (Splunk 10.0)

> **Problem Solved**: How does the pipe operator work in SPL?
> **Source**: KR 3.1, KR 3.2

---

## Overview

SPL uses a **pipeline** model where:
- Commands are separated by `|` (pipe)
- Data flows left to right
- Each command transforms the data for the next

```spl
search → filter → transform → output
index=web | where status>=400 | stats count BY host | table host, count
```

---

## Data Flow

### Event Pipeline

```
[Raw Events] → [Command 1] → [Modified Events] → [Command 2] → [Results]
```

### Example Flow

```spl
index=web                    | 10,000 events
| where status >= 400        | 1,000 events (filtered)
| stats count BY host        | 50 rows (aggregated)
| sort - count               | 50 rows (sorted)
| head 10                    | 10 rows (limited)
```

---

## Command Categories by Effect

| Category | Effect on Data | Examples |
|----------|----------------|----------|
| **Generating** | Creates initial events | `search`, `makeresults` |
| **Filtering** | Reduces event count | `where`, `dedup`, `head` |
| **Transforming** | Aggregates to new structure | `stats`, `chart` |
| **Field Ops** | Modifies fields | `eval`, `rename`, `fields` |
| **Output** | Sends results | `outputlookup`, `collect` |

---

## First Command: Generating

The first command must generate or retrieve data:

```spl
| Valid first commands
search index=web ...
| makeresults count=10
| inputlookup users.csv
| tstats count FROM datamodel=Web
| rest /services/apps
```

### Implicit Search

Bare text at start is implicit `search`:

```spl
| These are equivalent:
index=web error
search index=web error
```

---

## Pipeline Transformation

### Before and After

Each command sees output of previous:

```spl
index=web 
| eval bytes_mb = bytes / 1024 / 1024   ```  Adding field
| stats sum(bytes_mb) as total BY host   ```  Uses new field
| where total > 100                      ```  Uses aggregated field
```

### Field Availability

| Position | Available Fields |
|----------|------------------|
| After search | Original + extracted fields |
| After eval | + new calculated fields |
| After stats | ONLY BY fields + aggregations |
| After rename | Renamed field names |

---

## Key Concepts

### Schema-on-Read

Fields are extracted when searched, not when indexed:
- No predefined schema
- Any field can be created at search time

### Streaming vs Transforming

| Type | What Happens | Row Count |
|------|--------------|-----------|
| Streaming | Per-event modification | Same or less |
| Transforming | Aggregation | Usually much less |

After a **transforming** command, original events are gone:

```spl
index=web 
| stats count BY host    ``` events → aggregated rows
| table host, count      ``` can't access _raw anymore
```

---

## Operator Precedence

### In Expressions

| Priority | Operators |
|----------|-----------|
| 1 (highest) | `()` parentheses |
| 2 | `NOT` |
| 3 | `OR` |
| 4 | `AND` |
| 5 (lowest) | `XOR` |

### Boolean Example

```spl
| Evaluated as: error AND (NOT warning) OR critical
error NOT warning OR critical

| Use parentheses to clarify
error AND (NOT warning OR critical)
```

---

## Subsearch

Subsearches run **first**, results substitute into main search:

```spl
index=alerts [search index=users status=active | return 100 user]
              ↑
              └── Runs first, returns: user=alice OR user=bob OR ...
```

### Subsearch Limits

```
| maxout: 10,000 results (50,000 with join)
| maxtime: 60 seconds
```

---

## Pipeline Branches

### append

Adds results from another search:

```spl
index=web 
| stats count as web_count
| append [search index=api | stats count as api_count]
```

### appendpipe

Runs pipeline on current results and appends:

```spl
| stats sum(bytes) as total BY host
| appendpipe [stats sum(total) as grand_total]
```

---

## Common Patterns

### Filter → Transform → Format

```spl
index=web status>=400
| stats count BY host, status
| table host, status, count
```

### Generate → Calculate → Output

```spl
| makeresults count=100
| eval random = random() % 1000
| outputlookup random_data.csv
```

### Enrich → Analyze

```spl
index=firewall
| lookup geo_lookup ip AS src_ip OUTPUT country
| stats count BY country
```

---

## Common Mistakes

| Mistake | Problem | Fix |
|---------|---------|-----|
| Access _raw after stats | Field doesn't exist | Capture before aggregation |
| Filter after stats | Wrong fields | Filter before transform |
| Multiple generating commands | Invalid (except append) | Use append/union |
| Expecting order | Pipeline is parallel | Use sort explicitly |

---

## Related Topics

- [search-execution-model.md](search-execution-model.md) - How execution works
- [../commands/](../commands/) - Command reference
- [../performance/optimization-techniques.md](../performance/optimization-techniques.md) - Efficient pipelines
