# Output and Formatting Commands (Splunk 10.0)

> **Problem Solved**: How do I output results to files, indexes, or external systems?
> **Source**: KR 1.1, KR 1.2

---

## Command Overview

| Command | Best For | Type |
|---------|----------|------|
| `outputlookup` | Write to lookup table | Output |
| `collect` | Write to summary index | Output |
| `outputcsv` | Write to CSV file | Output |
| `sendemail` | Send email with results | Output |
| `transpose` | Pivot rows to columns | Transforming |
| `format` | Format subsearch output | Transforming |

---

## outputlookup

Write search results to a lookup table.

### Syntax

```spl
| outputlookup [create_empty=<bool>] [append=<bool>] 
               [createinapp=<bool>] [override_if_empty=<bool>] 
               <filename>
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `create_empty` | false | Create file even if no results |
| `append` | false | Append to existing file |
| `createinapp` | false | Create in current app |
| `override_if_empty` | false | Replace file even with no results |

### Patterns

```spl
| Save results to lookup
... | table user, status, last_seen | outputlookup user_status.csv

| Append to existing lookup
... | table ip, threat_level | outputlookup append=true threats.csv

| Create in specific app
... | outputlookup createinapp=true my_lookup.csv
```

### File Location

Lookups are created in `$SPLUNK_HOME/etc/apps/<app>/lookups/`

---

## collect

Write results to a summary index.

### Syntax

```spl
| collect [index=<string>] [marker=<string>] [spool=<bool>] 
          [testmode=<bool>] [addtime=<bool>] [file=<string>]
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `index` | **required** | Target summary index |
| `marker` | - | Key-value pairs appended to events |
| `spool` | true | Place in spool directory |
| `testmode` | false | Preview without writing |
| `addtime` | true | Prefix _time field |

### Patterns

```spl
| Write daily summary to summary index
... | stats count BY host, sourcetype 
    | collect index=summary marker="report_type=daily_count"

| Preview before writing
... | stats sum(bytes) BY src_ip 
    | collect index=summary testmode=true

| With custom marker for filtering
... | timechart span=1h count BY status
    | collect index=summary marker="search_name=hourly_status"
```

### Retrieve Summary Data

```spl
| Search summary index with marker
index=summary marker="report_type=daily_count"
```

---

## outputcsv

Write results to CSV file.

### Syntax

```spl
| outputcsv [create_empty=<bool>] [append=<bool>] 
            [singlefile=<bool>] [output_format=<csv|raw>] 
            <filename>
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `append` | false | Append to existing |
| `singlefile` | false | Single file (vs per-peer) |
| `output_format` | csv | csv or raw |

### File Location

Files created in `$SPLUNK_HOME/var/run/splunk/csv/`

```spl
| Export to CSV
... | table _time, host, status | outputcsv report.csv
```

---

## sendemail

Send email notification with results.

### Syntax

```spl
| sendemail to=<address> [cc=<address>] [bcc=<address>]
            [from=<address>] [subject=<string>] [message=<string>]
            [format=<table|raw|csv>] [inline=<bool>]
            [sendresults=<bool>] [sendpdf=<bool>] [sendcsv=<bool>]
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `to` | **required** | Recipients |
| `subject` | - | Email subject |
| `message` | - | Email body |
| `format` | table | Result format |
| `inline` | true | Include results in body |
| `sendresults` | false | Attach results |
| `sendpdf` | false | Attach PDF |
| `sendcsv` | false | Attach CSV |

```spl
| Send alert email
... | where severity="critical" 
    | sendemail to="ops@example.com" 
                subject="Critical Alert Detected"
                message="Please investigate immediately"
                format=table

| Send with attachments
... | sendemail to="reports@example.com"
                sendcsv=true sendpdf=true
```

### Requirements

Email server must be configured in `$SPLUNK_HOME/etc/system/local/alert_actions.conf`

---

## format

Format results for use in subsearch.

### Syntax

```spl
| format [quote=<bool>] [mvsep="<str>"] [maxresults=<int>] 
         ["<row-prefix>" "<col-prefix>" "<col-sep>" "<col-end>" "<row-sep>" "<row-end>"]
         [emptystr="<str>"]
```

### Default Format

Creates: `( ( field1="value1" AND field2="value2" ) OR ( ... ) )`

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `quote` | false | Wrap output in quotes, escape internal quotes |
| `mvsep` | "OR" | Multivalue separator |
| `maxresults` | 0 | Max rows (0=unlimited) |

```spl
| Create search string from results
index=alerts | stats values(src_ip) as ip | format

| Custom format
... | format "(" "(" "," ")" ";" ")"
```

---

## transpose

Pivot rows into columns (transpose table orientation).

> **Problem Solved**: "I need to flip rows and columns in my results"

### Syntax

```spl
| transpose [<int>] [column_name=<string>] [header_field=<field>] [include_empty=<bool>]
```

### Options

| Option | Default | Description |
|--------|---------|-------------|
| `<int>` | `5` | Max rows to transpose |
| `column_name=<string>` | `column` | Field name for original field names |
| `header_field=<field>` | - | Field to use as column headers |
| `include_empty=<bool>` | `true` | Include empty columns |

### Examples

**Basic transpose (first 5 rows):**
```spl
... | transpose
```

**Transpose 20 rows:**
```spl
... | transpose 20
```

**Use sourcetype as column headers:**
```spl
... | transpose column_name="Test Name" header_field=sourcetype include_empty=false
```

---

## Related Commands

### inputlookup

Read from lookup table.

```spl
| inputlookup [append=<bool>] [start=<int>] [max=<int>] 
              [where <clause>] <filename>
```

```spl
| Read all rows
| inputlookup users.csv

| Read with filter (efficient)
| inputlookup users.csv where status="active"

| Read with limit
| inputlookup users.csv max=100
```

### inputcsv

Read from CSV file.

```spl
| inputcsv <filename>
```

---

## Summary: When to Use Each

| Need | Command |
|------|---------|
| Persistent lookup table | `outputlookup` |
| Scheduled report storage | `collect` to summary index |
| One-time export | `outputcsv` |
| Alert notification | `sendemail` |
| Format for subsearch | `format` |

---

## Common Mistakes

| Mistake | Problem | Fix |
|---------|---------|-----|
| Missing index for collect | Error | Always specify `index=` |
| outputlookup overwriting | Data loss | Use `append=true` if needed |
| sendemail not working | Server not configured | Configure alert_actions.conf |
| Large collect jobs | Slow indexing | Summarize before collecting |

---

## Related Topics

- [data-enrichment.md](data-enrichment.md) - lookup/inputlookup
- [aggregation-and-statistics.md](aggregation-and-statistics.md) - Summarize before output
- [../performance/optimization-techniques.md](../performance/optimization-techniques.md) - Summary indexing
