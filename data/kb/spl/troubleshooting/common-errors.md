# Common Errors (Splunk 10.0)

> **Problem Solved**: I got an error message - what does it mean?
> **Source**: KR 7.1

---

## Search Errors

### "Error in 'search' command"

**Cause**: Syntax error in search expression

```spl
| Wrong
index=web AND status=200 OR status=500

| Right (add parentheses)
index=web (status=200 OR status=500)
```

### "Unknown search command"

**Cause**: Typo or non-existent command

```spl
| Wrong
index=web | stat count

| Right
index=web | stats count
```

### "Field does not exist"

**Cause**: Field not extracted or typo

**Fix**:
1. Check field name case (case-sensitive)
2. Verify field extraction for sourcetype
3. Check if field exists: `| fieldsummary`

---

## Memory Errors

### "The search memory usage exceeded the limit"

**Cause**: stats/chart command exceeded memory

**Limit**: 200 MB default (limits.conf)

**Fix**:
```spl
| Reduce cardinality before aggregation
index=web 
| bin _time span=1h    ``` aggregate time
| stats count BY _time ``` fewer groups
```

### "The mvexpand command exceeded memory limit"

**Cause**: Expanding multivalue with too many values

**Fix**:
```spl
| Add limit
| mvexpand field limit=100
```

---

## Subsearch Errors

### "subsearch reached maxout"

**Cause**: Subsearch returned > 10,000 results (truncated)

**Fix**:
```spl
| Limit subsearch results
index=main [search index=other | head 100 | return src_ip]

| Or use stats instead of subsearch
index=main OR index=other | stats count BY common_field
```

### "subsearch reached maxtime"

**Cause**: Subsearch took > 60 seconds

**Fix**:
- Simplify subsearch
- Add more filters
- Reduce time range

---

## Lookup Errors

### "Lookup table file not found"

**Cause**: Lookup file doesn't exist or wrong path

**Fix**:
1. Check: `$SPLUNK_HOME/etc/apps/<app>/lookups/`
2. Verify filename in transforms.conf
3. Check permissions

### "Lookup matching resulted in no value"

**Cause**: No match in lookup table

**Fix**:
- Use `OUTPUTNEW` to keep existing values
- Check for case sensitivity
- Verify lookup data contains expected values

---

## Join Errors

### "Join results exceed the internal limit"

**Cause**: Subsearch exceeded maxout for join (50,000)

**Fix**:
```spl
| Filter subsearch more aggressively
| join user [search index=hr | dedup user | fields user, dept]

| Or use lookup instead
| lookup user_info user OUTPUT dept
```

---

## Time Errors

### "Invalid time format"

**Cause**: strptime format doesn't match string

**Fix**:
```spl
| Check format matches exactly
| eval ts = strptime(time_field, "%Y-%m-%d %H:%M:%S")

| Debug: check what format you have
| eval sample = substr(time_field, 1, 20)
```

### "relative_time(): Invalid modifier"

**Cause**: Wrong syntax for time modifier

**Fix**:
```spl
| Wrong
| eval t = relative_time(_time, -1d)

| Right (quotes required)
| eval t = relative_time(_time, "-1d")
```

---

## Eval Errors

### "Error in eval command"

Common causes:

| Problem | Example | Fix |
|---------|---------|-----|
| Missing quotes | `field=value` | `field="value"` |
| Wrong boolean | `and` | `AND` (uppercase) |
| Missing function | `if(x, y)` | `if(x, y, z)` (3 args) |
| Type mismatch | `"5" + 1` | `tonumber("5") + 1` |

### "Error in case function"

**Cause**: Missing pairs or default

**Fix**:
```spl
| Every case needs condition, value pairs
| Add default with 1=1
| eval x = case(
    condition1, value1,
    condition2, value2,
    1=1, "default")
```

---

## Transaction Errors

### "Transaction processing exceeded memory limit"

**Cause**: Too many events in transaction groups

**Fix**:
```spl
| Add constraints
| transaction session_id maxspan=30m maxevents=1000
```

---

## Permission Errors

### "You do not have permission to search"

**Cause**: Role doesn't have search capability

**Fix**: Contact admin to add `schedule_search` or `search` capability

### "You do not have permission to access index"

**Cause**: Index not in allowed indexes for role

**Fix**: Contact admin to add index to role's `srchIndexesAllowed`

---

## Quick Reference

| Error | Likely Cause | Quick Fix |
|-------|--------------|-----------|
| Memory limit | High cardinality | Reduce groups |
| Subsearch maxout | Too many results | Add limit |
| Field not found | Case/extraction | Check name |
| Lookup not found | Wrong path | Check file |
| Time format | Wrong strptime | Match exactly |
| Eval error | Syntax | Check quotes/case |

---

## Related Topics

- [debugging-techniques.md](debugging-techniques.md) - Systematic debugging
- [../performance/limits-and-constraints.md](../performance/limits-and-constraints.md) - Limit values
- [../performance/anti-patterns.md](../performance/anti-patterns.md) - Avoid errors
