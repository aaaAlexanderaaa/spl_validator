# Debugging Techniques (Splunk 10.0)

> **Problem Solved**: How do I systematically debug SPL issues?
> **Source**: KR 7.2

---

## Debugging Workflow

```
1. Reproduce ─→ 2. Isolate ─→ 3. Inspect ─→ 4. Fix ─→ 5. Verify
```

---

## Step 1: Reproduce

### Run Search Manually

```spl
| Run exactly as scheduled/saved
| Check same time range
| Use same user permissions
```

### Compare Results

- Expected vs actual
- Timeline of changes
- Works in one app, not another?

---

## Step 2: Isolate

### Simplify Search

Remove commands until it works:

```spl
| Original (broken)
index=web | eval x = y | where z > 10 | stats count BY foo

| Step 1
index=web | eval x = y | where z > 10

| Step 2
index=web | eval x = y

| Step 3
index=web
```

### Binary Search

For long pipelines, remove half at a time:

```spl
| Keep first half → works?
| Keep second half → works?
| Narrow to problem command
```

---

## Step 3: Inspect

### Job Inspector

Access: Click job ▸ Inspect Job

| Metric | What to Check |
|--------|---------------|
| **Execution Time** | Which phase is slow? |
| **Event Count** | Expected number? |
| **Scanned Events** | >> matched events? |
| **Memory** | Near limit? |

### Key Metrics

```
Search.totalTime      - Total execution time
Search.dispatchTime   - Time to dispatch
Search.eventCount     - Final event count
Search.scanCount      - Events scanned
```

### Debug with Stats

Add intermediate stats to understand data:

```spl
index=web 
| stats count BY status   ``` Check distribution
| where status >= 400
| stats count             ``` Check remaining
```

### Check Field Values

```spl
| See what values exist
index=web | stats count BY status | sort - count

| Check field extraction
index=web | fieldsummary | table field, count, distinct_count

| Sample values
index=web | head 10 | table field1, field2, field3
```

---

## Step 4: Common Issues

### No Results

| Check | Command |
|-------|---------|
| Time range | Try `earliest=-24h` |
| Index exists | `| eventcount summarize=false index=*` |
| Events exist | `index=myindex | head 1` |
| Field values | `index=myindex | stats count BY field` |

### Wrong Results

| Check | Cause |
|-------|-------|
| Unexpected count | Subsearch truncated |
| Missing events | Filter too aggressive |
| Duplicate events | Join multiplied |
| Wrong time | Timezone issue |

### Slow Search

| Symptom | Likely Cause |
|---------|--------------|
| Long dispatch | Too many buckets |
| Long execution | No early filtering |
| Near timeout | Too much data |

---

## Step 5: Debugging Tools

### Search.log

```spl
index=_internal sourcetype=splunkd component=SearchParser OR component=Search
    search_id="<your_search_id>"
| table _time, component, message
```

### Audit Log

```spl
index=_audit action=search
| table _time, user, search, total_run_time
```

### Metrics

```spl
index=_introspection component=PerProcess
| stats avg(mem_used) BY process_type
```

---

## Debugging by Error Type

### Syntax Errors

```spl
| Check: Parentheses balanced?
| Check: Quotes matched?
| Check: Command spelled correctly?
| Check: Boolean operators uppercase?
```

### Logic Errors

```spl
| Insert intermediate | table to see data
index=web 
| table status, bytes       ``` What do I have here?
| where status >= 400
| table status, bytes       ``` What's left?
```

### Performance Issues

```spl
| Check: Filtering early?
| Check: Using indexed fields?
| Check: Time range narrow enough?
| Check: Using tstats where possible?
```

---

## Debug Output Patterns

### Show Data at Each Step

```spl
| eval _debug_step1 = status
| ... commands ...
| eval _debug_step2 = new_status
| table _debug_*
```

### Count at Each Step

```spl
index=web 
| eval count1 = 1 | stats count as step1
| append 
    [search index=web 
    | where status >= 400 
    | eval count2 = 1 | stats count as step2]
```

---

## Quick Reference

| Problem | Debug Approach |
|---------|----------------|
| No results | Check time, index, filter |
| Wrong count | Add intermediate stats |
| Too slow | Job Inspector, add fields early |
| Error message | Look up in common-errors.md |
| Intermittent | Check scheduled search history |

---

## Related Topics

- [common-errors.md](common-errors.md) - Error reference
- [../performance/optimization-techniques.md](../performance/optimization-techniques.md) - Fix slow searches
- [../fundamentals/search-execution-model.md](../fundamentals/search-execution-model.md) - How searches work
