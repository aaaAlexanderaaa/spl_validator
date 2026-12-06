# Field Manipulation Commands (Splunk 10.0)

> **Problem Solved**: How do I create, transform, and organize fields?
> **Source**: KR 1.1, KR 1.2, KR 2.1

---

## Command Overview

| Command | Best For | Type |
|---------|----------|------|
| `eval` | Create/calculate fields | Streaming-Distributable |
| `rex` | Regex field extraction | Streaming-Distributable |
| `extract`/`kv` | Key-value extraction | Streaming |
| `fields` | Include/exclude fields | Streaming-Distributable |
| `rename` | Rename fields | Streaming-Distributable |
| `table` | Format output as table | Streaming |
| `spath` | Extract from JSON/XML | Streaming |

---

## eval

Create or calculate fields with expressions.

### Syntax

```spl
| eval <field>=<expression> [, <field>=<expression> ...]
```

### Operators

| Type | Operators |
|------|-----------|
| Arithmetic | `+`, `-`, `*`, `/`, `%` |
| Comparison | `=`, `!=`, `<`, `>`, `<=`, `>=` |
| Boolean | `AND`, `OR`, `NOT` (UPPERCASE) |
| String concat | `.` (period) |

### Patterns

```spl
| Create calculated field
... | eval bytes_mb = bytes / 1024 / 1024

| Conditional field
... | eval severity = if(status >= 500, "error", 
                         if(status >= 400, "warning", "ok"))

| Multi-condition with case
... | eval category = case(
        status < 300, "success",
        status < 400, "redirect",
        status < 500, "client_error",
        1=1, "server_error")

| String manipulation
... | eval full_name = upper(first_name) . " " . lower(last_name)

| Multiple fields in one eval
... | eval bytes_kb = bytes/1024, 
          duration_min = duration/60,
          status_group = substr(status, 1, 1) . "xx"
```

### Common Functions

| Category | Functions |
|----------|-----------|
| String | `len()`, `lower()`, `upper()`, `substr()`, `trim()`, `replace()` |
| Math | `round()`, `ceil()`, `floor()`, `abs()`, `sqrt()`, `pow()` |
| Conditional | `if()`, `case()`, `coalesce()`, `nullif()`, `validate()` |
| Type | `tonumber()`, `tostring()`, `typeof()` |
| Null | `isnull()`, `isnotnull()`, `null()` |

---

## rex

Extract fields using regular expressions.

### Syntax

```spl
| rex [field=<field>] [max_match=<int>] (<regex> | mode=sed <sed-expr>)
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `field` | _raw | Source field |
| `max_match` | 1 | Max matches (0=unlimited) |
| `mode=sed` | - | Sed substitution mode |

### Named Groups

Use `(?<fieldname>pattern)` syntax:

```spl
| Extract IP and port
... | rex "(?<src_ip>\d+\.\d+\.\d+\.\d+):(?<src_port>\d+)"

| Extract from specific field
... | rex field=uri "(?<path>/[^?]+)\?(?<query>.*)"

| Multiple matches
... | rex max_match=0 "user=(?<users>\w+)"
```

### Sed Mode

```spl
| Replace pattern
... | rex mode=sed field=message "s/password=\S+/password=REDACTED/g"

| Transliterate characters
... | rex mode=sed "y/abc/ABC/"
```

---

## fields

Include or exclude fields from results.

### Syntax

```spl
| fields [+|-] <field-list>
```

### Usage

| Mode | Syntax | Effect |
|------|--------|--------|
| Include | `fields field1, field2` | Keep only listed |
| Include (explicit) | `fields + field1` | Same as above |
| Exclude | `fields - field1, field2` | Remove listed |

```spl
| Keep only these fields
... | fields _time, host, status, latency

| Remove internal fields
... | fields - _raw, _time, _indextime

| Wildcard support
... | fields src_*, dest_*
```

### Performance Tip

> Place `fields` early to reduce data transfer from indexers.

---

## rename

Rename fields.

### Syntax

```spl
| rename <old-field> AS <new-field> [, ...]
```

### Patterns

```spl
| Simple rename
... | rename src_ip AS source_address

| Multiple renames
... | rename src_ip AS source, dest_ip AS destination

| Wildcard rename
... | rename *_ip AS *_address
... | rename src_* AS source_*
```

---

## table

Format results as a table with specified columns.

### Syntax

```spl
| table <field-list>
```

```spl
| Ordered output
... | table _time, host, status, latency

| Wildcard columns
... | table _time, src_*, dest_*
```

### table vs fields

| Command | Effect |
|---------|--------|
| `fields` | Removes fields, keeps event structure |
| `table` | Formats as table, reorders columns |

---

## spath

Extract fields from structured data (JSON, XML).

### Syntax

```spl
| spath [input=<field>] [path=<path>] [output=<field>]
```

### Path Syntax

| Format | JSON Path | XML Path |
|--------|-----------|----------|
| Nested | `data.user.name` | XPath |
| Array | `items[0]`, `items{}` | - |
| Wildcard | `users{}.name` | - |

```spl
| Auto-extract all JSON fields
... | spath

| Extract specific path
... | spath path=data.items[0].name output=first_item

| Extract from non-_raw field
... | spath input=json_payload path=status
```

### Performance Tip

> Without `path`, spath extracts **all** fields (limit: 5000 chars). Specify paths for large JSON.

---

## extract / kv

Extract key-value pairs from unstructured text.

> **Problem Solved**: "I need to extract key-value pairs from unstructured text"

### Syntax

```spl
| extract [<options>] [<extractor-name>]
```

Alias: `kv`

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `kvdelim=<string>` | - | Characters separating key from value (e.g., `=:`) |
| `pairdelim=<string>` | - | Characters separating key-value pairs (e.g., `\|;`) |
| `segment=<bool>` | `false` | Note locations of KV pairs in results |
| `reload=<bool>` | `false` | Force reload props/transforms.conf |
| `maxchars=<int>` | `10240` | Characters to look into event |
| `mv_add=<bool>` | - | Create multivalue fields |
| `clean_keys=<bool>` | - | Clean keys per transforms.conf |

### Examples

**Use transforms.conf stanza:**
```spl
... | extract access-extractions
```

**Custom delimiters:**
```spl
... | extract pairdelim="|;", kvdelim="=:", auto=f
```

**Reload config:**
```spl
... | extract reload=true
```

### extract vs rex

| Use Case | extract/kv | rex |
|----------|------------|-----|
| Standard `key=value` | ✅ Best | Overkill |
| Custom delimiters | ✅ pairdelim/kvdelim | Possible |
| Complex patterns | ❌ | ✅ Full regex |
| Multiple captures | ❌ | ✅ Named groups |

> [!TIP]
> Use `extract` for simple key=value pairs; use `rex` for complex patterns.

---

## foreach

Iterate over fields matching a wildcard, or values in a multivalue/JSON array field.

> **Problem Solved**: "I need to iterate over fields or multivalue elements"

### Syntax

```spl
| foreach <field-pattern>+ [mode=<mode>] [<template-options>] [<subsearch>]
```

### Modes

| Mode | Description |
|------|-------------|
| `multifield` | Iterate over fields matching wildcard (default) |
| `multivalue` | Iterate over values in a multivalue field |
| `json_array` | Iterate over elements in a JSON array |
| `auto_collections` | Auto-detect multivalue or JSON array |

### Template Variables

| Variable | Description |
|----------|-------------|
| `<<FIELD>>` | Full field name |
| `<<MATCHSTR>>` | Part matching wildcards |
| `<<MATCHSEG1>>` | First wildcard match |
| `<<MATCHSEG2>>` | Second wildcard match |
| `<<ITEM>>` | Element in MV/array iteration |
| `<<ITER>>` | Zero-based iterator index |

### Examples

**Sum all fields matching pattern:**
```spl
... | eval total=0 | foreach test* [eval total=total + <<FIELD>>]
```

**Iterate multivalue field:**
```spl
... | eval mv=mvappend("1","2","3"), total=0 | foreach mode=multivalue mv [eval total=total + <<ITEM>>]
```

**Create numbered fields from MV:**
```spl
... | eval mv=mvappend("a","b","c") | foreach mode=multivalue mv [eval field_<<ITER>> = <<ITEM>>]
```

**Use wildcard match segments:**
```spl
... | foreach myField* [eval new_<<MATCHSTR>> = <<FIELD>> + someField<<MATCHSTR>>]
```

---

## filldown

Fill null values with the previous non-null value.

> **Problem Solved**: "I need to fill gaps with the last known value"

### Syntax

```spl
| filldown [<field-list>]
```

### Examples

**Fill all fields:**
```spl
... | filldown
```

**Fill specific fields:**
```spl
... | filldown count score*
```

> [!TIP]
> Without a field list, applies to **all** fields. Related: `fillnull` for static values.

---

## strcat

Concatenate fields and literals into a new field.

> **Problem Solved**: "I need to combine fields into a single string"

### Syntax

```spl
| strcat [allrequired=<bool>] <source-fields/literals> <dest-field>
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `allrequired` | `false` | Only write if all source fields exist |

### Examples

**Combine host and port:**
```spl
... | strcat host "::" port address
```

**Combine IPs with separator:**
```spl
... | strcat sourceIP "/" destIP comboIP
```

> [!NOTE]
> Quoted values are literals; unquoted are field names. Destination field is always last.

---

## rangemap

Map numeric values to named categories.

> **Problem Solved**: "I need to categorize numeric values into ranges"

### Syntax

```spl
| rangemap field=<field> <name>=<low>-<high> [<name>=<low>-<high>...] [default=<string>]
```

### Examples

**Map seconds to colors:**
```spl
... | rangemap field=date_second green=1-30 blue=31-39 red=40-59 default=gray
```

**Severity levels:**
```spl
... | rangemap field=count low=0-0 elevated=1-100 default=severe
```

> [!NOTE]
> Creates a `range` field with the matching category name.

---

## Comparison: eval vs rex

| Use Case | eval | rex |
|----------|------|-----|
| Calculate values | ✅ | ❌ |
| Simple extraction | ❌ | ✅ |
| Pattern matching | Basic (match()) | Full regex |
| Substitution | replace() | mode=sed |

---

## Common Mistakes

| Mistake | Problem | Fix |
|---------|---------|-----|
| `eval field = if(...)` with wrong case | Boolean fails | Use UPPERCASE AND/OR |
| rex without named group | No extraction | Use `(?<name>...)` |
| fields at end | Wasted transfer | Move early in pipeline |
| spath on huge JSON | Slow | Specify `path=` |

---

## Related Topics

- [../functions/eval-functions.md](../functions/eval-functions.md) - Complete function reference
- [filtering-and-selection.md](filtering-and-selection.md) - where uses eval expressions
- [aggregation-and-statistics.md](aggregation-and-statistics.md) - Stats with calculated fields
