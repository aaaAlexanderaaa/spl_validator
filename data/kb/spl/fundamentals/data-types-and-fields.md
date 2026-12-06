# Data Types and Fields (Splunk 10.0)

> **Problem Solved**: What data types does SPL support and how do fields work?
> **Source**: KR 3.3

---

## Field Types

Splunk fields can contain:

| Type | Description | Example |
|------|-------------|---------|
| String | Text values | `"error"`, `"192.168.1.1"` |
| Number | Integer or float | `200`, `3.14` |
| Boolean | True/false | `true`, `false()` |
| Null | Missing/empty | (no value) |
| Multivalue | Multiple values | list of values |

### Type Detection

Splunk automatically detects types:

```spl
| eval type = typeof(field)
| Possible: "String", "Number", "Bool", "NULL"
```

---

## Default Fields

Every event has these fields:

| Field | Description | Example |
|-------|-------------|---------|
| `_time` | Event timestamp (epoch) | 1768601400 |
| `_raw` | Original event text | Full log line |
| `host` | Source host | "webserver01" |
| `source` | Data source path | "/var/log/apache/access.log" |
| `sourcetype` | Data format type | "access_combined" |
| `index` | Storage index | "main" |
| `_indextime` | When indexed | Epoch time |
| `linecount` | Lines in event | 1 |
| `splunk_server` | Which indexer | "idx01" |

### Internal Fields

Fields starting with `_` are internal:

| Field | Description |
|-------|-------------|
| `_time` | Event time |
| `_raw` | Raw text |
| `_indextime` | Index time |
| `_cd` | Internal address |
| `_bkt` | Bucket ID |
| `_si` | Search index info |

---

## Field Extraction

### Automatic (Search-Time)

Splunk extracts fields based on:
1. **props.conf** patterns
2. **transforms.conf** regex
3. **Automatic key=value** extraction

### Manual Extraction

```spl
| rex for named patterns
| rex field=_raw "user=(?<username>\w+)"

| spath for JSON/XML
| spath input=json_field path=data.user

| Extract key=value pairs
index=mydata | kv
```

---

## Indexed vs Extracted Fields

| Type | When Created | Performance | Examples |
|------|--------------|-------------|----------|
| **Indexed** | At index time | ✅ Fast | `host`, `source`, `sourcetype`, index |
| **Extracted** | At search time | ⚠️ Slower | Regex patterns, JSON fields |

### Check Field Type

```spl
| Use tstats for indexed fields (very fast)
| tstats count WHERE index=web BY host
```

---

## Field Names

### Valid Names

- Start with letter or underscore
- Contain letters, numbers, underscores
- Case-sensitive

### Reserved/Special

| Name | Meaning |
|------|---------|
| `_time` | Event timestamp |
| `_raw` | Raw event |
| `index` | Index name |
| `host` | Host name |
| `source` | Source path |
| `sourcetype` | Source type |

### Escaping Field Names

Fields with special characters need quotes:

```spl
| Field with spaces or special chars
| eval 'my field' = value
| rename "field.name" AS new_name
```

---

## Null and Empty Values

### Null vs Empty

| State | Meaning | Test |
|-------|---------|------|
| Null | Field doesn't exist | `isnull(field)` |
| Empty | Field = "" | `field=""` |

### Null Handling

```spl
| Check null
| where isnotnull(field)

| Default for null
| eval field = coalesce(field, "default")

| Remove null fields
| fields - fieldname   ``` doesn't help
| fillnull value="N/A" fieldname
```

---

## Type Coercion

Splunk auto-converts types:

| Operation | Coercion |
|-----------|----------|
| Arithmetic | To number |
| Comparison `<` `>` | To number if possible |
| Concatenation `.` | To string |
| Boolean | To bool |

### Explicit Conversion

```spl
| eval num_val = tonumber(string_field)
| eval str_val = tostring(num_field)
| eval int_val = toint(float_field)
```

---

## Multivalue Fields

A single field can hold multiple values:

```spl
| Create multivalue
| eval tags = split("a,b,c", ",")

| Count values
| eval tag_count = mvcount(tags)

| Access by index
| eval first_tag = mvindex(tags, 0)
```

---

## Field Aliases

Define aliases in `props.conf`:

```
[myapp:logs]
FIELDALIAS-user = username AS user
```

---

## Calculated Fields

Add calculated fields automatically:

```
[myapp:logs]
EVAL-bytes_kb = bytes / 1024
```

---

## Common Mistakes

| Mistake | Problem | Fix |
|---------|---------|-----|
| Compare null with `=` | Never matches | Use `isnull()` |
| Assume string is number | Math fails | Use `tonumber()` |
| Case mismatch | Field not found | Check exact case |
| Using reserved name | Confusion | Use different name |

---

## Related Topics

- [pipeline-semantics.md](pipeline-semantics.md) - How data flows
- [../commands/field-manipulation.md](../commands/field-manipulation.md) - Field commands
- [../functions/eval-functions.md](../functions/eval-functions.md) - Type functions
