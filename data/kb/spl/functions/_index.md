# SPL Functions Reference

Functions used in `eval`, `stats`, and `where` commands.

## Function Categories

### Eval Functions (47+)

| Category | Functions |
|----------|-----------|
| **String** | len, lower, upper, substr, replace, trim, split |
| **Math** | abs, ceil, floor, round, pow, sqrt, log, ln, exp |
| **Conditional** | if, case, coalesce, nullif, validate |
| **Conversion** | tonumber, tostring, printf |
| **Informational** | typeof, isbool, isnum, isstr, isnull |
| **Crypto** | md5, sha1, sha256, sha512 |

### Stats Aggregation Functions (25)

| Function | Description |
|----------|-------------|
| `count` | Count events |
| `sum` / `avg` | Total / average |
| `min` / `max` | Minimum / maximum |
| `first` / `last` | First / last value seen |
| `earliest` / `latest` | By _time |
| `values` / `list` | Unique / all values |
| `dc` / `estdc` | Distinct count |
| `perc<N>` / `p<N>` | Percentile |
| `stdev` / `var` | Standard deviation / variance |

### Multivalue Functions

| Function | Purpose |
|----------|---------|
| `mvcount` | Count values |
| `mvindex` | Get by index |
| `mvjoin` | Join to string |
| `mvsort` | Sort values |
| `mvfilter` | Filter values |
| `mvappend` | Combine MVs |
| `split` | String → MV (eval function) |

> Note: `makemv` and `mvexpand` are SPL **commands** (not functions). See `kb/spl/commands/field-manipulation.md`.

### Time Functions

| Function | Purpose |
|----------|---------|
| `now()` | Current epoch time |
| `time()` | Event time |
| `relative_time()` | Time + modifier |
| `strftime()` | Format time |
| `strptime()` | Parse time string |

### JSON Functions (17)

| Function | Purpose |
|----------|---------|
| `json_object()` | Create JSON object |
| `json_array()` | Create JSON array |
| `json_extract()` | Get value by path |
| `json_set()` | Set value by path |
| `json_keys()` | Get all keys |
| `json_valid()` | Validate JSON |
| `json_array_to_mv()` | JSON array to MV |
| `mv_to_json_array()` | MV to JSON array |

## Detailed Documentation
- [eval-functions.md](eval-functions.md)
- [stats-aggregations.md](stats-aggregations.md)
- [multivalue-functions.md](multivalue-functions.md)
- [time-functions.md](time-functions.md)
- [json-functions.md](json-functions.md)
