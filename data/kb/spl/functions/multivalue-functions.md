# Multivalue Functions (Splunk 10.0)

> **Problem Solved**: How do I work with multivalue fields?
> **Source**: KR 2.3

---

## Overview

Multivalue (MV) fields contain multiple values in a single field. They're created by:
- `stats values()/list()`
- `split()` (eval function) or `makemv` (command)
- Field extraction with multiple matches

---

## Creating Multivalue Fields

| Function/Command | Description |
|------------------|-------------|
| `split(str, delim)` | Split string into MV (eval) |
| `makemv` | Split string into MV (command) |
| `mvcombine` | Combine rows into MV |

### split() Function

```spl
| eval tags = split(tag_string, ",")
| eval parts = split(path, "/")
```

### makemv Command

```spl
| makemv delim="," field=tags
| makemv tokenizer="(\w+)" field=words
```

---

## Counting and Accessing

| Function | Description |
|----------|-------------|
| `mvcount(mv)` | Count of values |
| `mvindex(mv, start, end)` | Get value(s) by index |
| `mvfind(mv, regex)` | Index of first match |
| `mvrange(start, end, step)` | Generate numeric range |

### Indexing (0-based)

```spl
| eval first = mvindex(values, 0)
| eval last = mvindex(values, -1)
| eval subset = mvindex(values, 0, 2)
| eval position = mvfind(tags, "error")
```

`mvindex(values, 0, 2)` returns the first 3 elements (0-based, inclusive range).

---

## Transforming

| Function | Description |
|----------|-------------|
| `mvsort(mv)` | Sort values |
| `mvdedup(mv)` | Remove duplicates |
| `mvfilter(mv)` | Filter by expression |
| `mvmap(mv, expr, [var])` | Transform each value (optional replacement variable) |
| `mvreverse(mv)` | Reverse value order |

### Examples

```spl
| Sort values
| eval sorted_tags = mvsort(tags)

| Remove duplicates
| eval unique_tags = mvdedup(tags)

| Filter values
| eval errors = mvfilter(match(messages, "error"))
| eval high_values = mvfilter(values > 100)

| Transform each value
| eval upper_tags = mvmap(tags, upper(tags))
| eval prefixed = mvmap(ids, "ID-" . ids)

| Use a replacement variable (when the MV field name is not a convenient placeholder)
| eval squares = mvmap(mvappend(mv1, mv2), x*x, "x")
```

### mvfilter vs mvmap

| Function | Purpose | Returns |
|----------|---------|---------|
| `mvfilter` | Keep matching values | Filtered MV |
| `mvmap` | Transform each value | Transformed MV |

---

## Combining

| Function | Description |
|----------|-------------|
| `mvappend(mv1, mv2, ...)` | Combine MVs |
| `mvzip(mv1, mv2, delim)` | Zip two MVs together |
| `mvjoin(mv, delim)` | Join into single string |

### Examples

```spl
| Combine multiple MV fields
| eval all_users = mvappend(admins, users, guests)

| Zip corresponding values
| eval pairs = mvzip(keys, values, "=")
| Results: key1=val1, key2=val2, ...

| Join back to string
| eval tag_string = mvjoin(tags, ", ")
```

---

## Expanding

| Command | Description |
|---------|-------------|
| `mvexpand` | Expand MV to multiple events |

### Syntax

```spl
| mvexpand <field> [limit=<int>]
```

### Example

```spl
| Before: One event with tags = [a, b, c]
| mvexpand tags
| After: Three events with tags = a, b, c respectively
```

### Limit

Default limit from limits.conf: `max_mem_usage_mb = 500`

---

## Summary of All MV Functions

| Category | Functions |
|----------|-----------|
| **Create** | split |
| **Count/Access** | mvcount, mvindex, mvfind, mvrange |
| **Transform** | mvsort, mvdedup, mvfilter, mvmap, mvreverse |
| **Combine** | mvappend, mvzip, mvjoin |
| **Expand** | (none) |

Related MV commands:
- `makemv` (create MV fields)
- `mvcombine` (combine rows into MV)
- `mvexpand` (expand MV into multiple events)

---

## Common Patterns

### Get All Unique Values

```spl
| stats values(user) as users BY session
| eval user_count = mvcount(users)
```

### Parse Comma-Separated Values

```spl
| eval items = split(csv_field, ",")
| eval items = mvmap(items, trim(items))
```

This trims each element of the multivalue field.

### Find If Value Exists

```spl
| eval has_error = if(mvfind(tags, "error") >= 0, "yes", "no")
```

### Iterate Over Values

```spl
| mvexpand tags
| stats count BY tags
```

### Create Key-Value Pairs

```spl
| eval kv_pairs = mvzip(mvmap(keys, keys."="), values, "")
| eval config = mvjoin(kv_pairs, "&")
```

---

## Common Mistakes

| Mistake | Problem | Fix |
|---------|---------|-----|
| mvindex(mv, 1) for first | Gets second element | Use index 0 |
| mvfilter without quotes | Syntax error | Wrap expression correctly |
| mvexpand on large MV | Memory issues | Add `limit=N` |
| Expecting MV from single value | Not MV | Check with mvcount |

---

## Related Topics

- [eval-functions.md](eval-functions.md) - split() function
- [stats-aggregations.md](stats-aggregations.md) - values()/list()
- [../commands/field-manipulation.md](../commands/field-manipulation.md) - makemv command
