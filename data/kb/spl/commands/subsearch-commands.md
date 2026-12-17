# Subsearch Commands

Commands for working with subsearches, iterating over results, generating time ranges, and formatting subsearch output.

---

## map

Looping operator that runs a search for each result from the preceding search.

> **Problem Solved**: "I need to run a search for each result of another search"

### Syntax

```spl
map search="<search-string>" [maxsearches=<int>]
map <saved-search-name> [maxsearches=<int>]
```

### Arguments

| Argument | Default | Description |
|----------|---------|-------------|
| `search="<string>"` | - | Search string with `$field$` token substitution |
| `<saved-search-name>` | - | Name of a saved search to run |
| `maxsearches=<int>` | `10` | Maximum iterations (warning if exceeded) |

### Token Variables

- `$fieldname$` - Replaced with field value (quote-escaped if in quotes)
- `$_serial_id$` - 1-based serial number of current iteration

### Examples

**Run subsearch for each localized time range:**
```spl
error | localize | map search="search starttimeu::$start$ endtimeu::$end$"
```

**Use a saved search:**
```spl
error | localize | map mytimebased_savedsearch
```

### Gotchas

> [!WARNING]
> Default `maxsearches=10` limits iterations. Increase for larger datasets.

> [!NOTE]
> Token values inside quotes are automatically quote-escaped.

---

## format

Formats subsearch results into a single search string. Used implicitly by subsearches.

> **Problem Solved**: "I need to pass subsearch results as a search filter"

### Syntax

```spl
format [quote=<bool>] [mvsep="<separator>"] [maxresults=<int>]
       ["<row-prefix>" "<col-prefix>" "<col-sep>" "<col-end>" "<row-sep>" "<row-end>"]
```

### Optional Arguments

| Argument | Default | Description |
|----------|---------|-------------|
| `quote=<bool>` | `false` | Wrap output in quotes, escape internal quotes |
| `mvsep="<string>"` | `OR` | Multivalue field separator |
| `maxresults=<int>` | `0` (unlimited) | Maximum results to format |

### Default Format Strings

| Position | Default | Description |
|----------|---------|-------------|
| row-prefix | `(` | Start of each row |
| col-prefix | `(` | Start of each column |
| col-sep | `AND` | Between columns |
| col-end | `)` | End of each column |
| row-sep | `OR` | Between rows |
| row-end | `)` | End of each row |

### Examples

**Default format:**
```spl
... | head 2 | fields source, sourcetype, host | format
```
Output: `( ( host="server1" AND source="syslog.log" AND sourcetype="syslog" ) OR ( host="server2" AND source="app.log" AND sourcetype="syslog" ) )`

**Custom format:**
```spl
... | head 2 | fields source, sourcetype, host | format "[" "[" "&&" "]" "||" "]"
```

**For use with searchmatch():**
```spl
... | eval is_top5 = if(searchmatch([inputcsv test.csv | top 5 user | fields user | format quote=true]),"true","false")
```

---

## return

Convenient way to return values from a subsearch, with automatic formatting.

> **Problem Solved**: "I need a simpler way to pass values from subsearch"

### Syntax

```spl
return [<count>] [<alias>=<field>]* [<field>]* [$<field>]*
```

### Arguments

| Syntax | Description |
|--------|-------------|
| `<count>` | Number of rows to use (default: 1) |
| `<field>` | Return as `field=value` |
| `<alias>=<field>` | Return as `alias=value` |
| `$<field>` | Return just the value (for eval) |

### Examples

**Return IP from most recent login:**
```spl
error [ search user=amrit | return ip]
```

**Return multiple rows with OR:**
```spl
error [ search login | return 2 user, ip]
```
Output: `(user=user1 ip=192.0.2.1) OR (user=user2 ip=192.0.2.2)`

> [!TIP]
> `return` replaces the need for `head`, `fields`, `rename`, `format`, and `dedup` in most subsearch scenarios.

---

## appendpipe

Appends the result of a subpipeline to current results.

> **Problem Solved**: "I need to add summary rows to my results"

### Syntax

```spl
appendpipe [run_in_preview=<bool>] [<subpipeline>]
```

### Arguments

| Argument | Default | Description |
|----------|---------|-------------|
| `run_in_preview=<bool>` | - | Whether to run during preview mode |

### Examples

**Add subtotals:**
```spl
index=_audit | stats count by action user 
| appendpipe [stats sum(count) as count by action | eval user = "ALL USERS"] 
| sort action
```

> [!NOTE]
> The subpipeline receives a copy of current results, and its output is appended to the original results.

---

## gentimes

Generates time range results for iteration with `map`.

> **Problem Solved**: "I need to generate time ranges for iteration"

### Syntax

```spl
| gentimes start=<timestamp> [end=<timestamp>] [increment=<increment>]
```

### Arguments

| Argument | Description |
|----------|-------------|
| `start=<timestamp>` | Start time: `MM/DD/YYYY[:HH:MM:SS]` or `-N` (days ago) |
| `end=<timestamp>` | End time (default: now) |
| `increment=<int>(s\|m\|h\|d)` | Time increment (default: 1d) |

### Output Fields

- `starttime` - Start of range (epoch)
- `endtime` - End of range (epoch)
- `starthuman` - Human-readable start
- `endhuman` - Human-readable end

### Examples

**Daily ranges from Oct 25 to now:**
```spl
| gentimes start=10/25/07
```

**Ranges from 30 to 27 days ago:**
```spl
| gentimes start=-30 end=-27
```

**Hourly ranges:**
```spl
| gentimes start=10/1/07 end=10/5/07 increment=1h
```

**Combine with map:**
```spl
| gentimes start=-7 | map search="search earliest=$starttime$ latest=$endtime$ error | stats count"
```

---

## loadjob

Loads events or results from a previously completed search job.

> **Problem Solved**: "I need to reuse results from a previous search"

### Syntax

```spl
| loadjob <sid> [events=<bool>]
| loadjob savedsearch="<user>:<app>:<name>" [events=<bool>] [job_delegate=<string>] [artifact_offset=<int>]
```

### Arguments

| Argument | Default | Description |
|----------|---------|-------------|
| `<sid>` | - | Search job ID (e.g., `1233886270.2`) |
| `savedsearch="..."` | - | Saved search identifier: `user:app:name` |
| `events=<bool>` | `false` | Load events (true) or results (false) |
| `job_delegate=<string>` | `scheduler` | User who ran the job |
| `artifact_offset=<int>` | `0` | Load older artifact (0=latest) |

### Examples

**Load events from job ID:**
```spl
| loadjob 1233886270.2 events=t
```

**Load results from saved search:**
```spl
| loadjob savedsearch="admin:search:MySavedSearch"
```

---

## Related Topics

- [Data Enrichment](data-enrichment.md) - `lookup`, `join`, `append`
- [Aggregation and Statistics](aggregation-and-statistics.md) - `stats`, `timechart`
