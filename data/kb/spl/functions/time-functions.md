# Time Functions (Splunk 10.0)

> **Problem Solved**: How do I parse, format, and calculate with timestamps?
> **Source**: KR 2.4

---

## Overview

Time functions work with:
- Epoch timestamps (seconds since 1970)
- Human-readable time strings
- Relative time modifiers

---

## Core Functions

| Function | Description |
|----------|-------------|
| `now()` | Current epoch time |
| `time()` | Event's _time (in eval) |
| `relative_time(time, modifier)` | Apply relative modifier |
| `strftime(time, format)` | Format epoch to string |
| `strptime(str, format)` | Parse string to epoch |

---

## Getting Time

### now() vs time()

| Function | Returns |
|----------|---------|
| `now()` | Current time (when search runs) |
| `time()` | Event's _time field value |

```spl
| eval search_time = now()
| eval event_time = time()
| eval age = now() - _time
```

---

## Formatting Time (strftime)

Convert epoch to human-readable string.

### Syntax

```spl
| eval formatted = strftime(_time, "<format>")
```

### Format Specifiers

| Specifier | Description | Example |
|-----------|-------------|---------|
| `%Y` | 4-digit year | 2026 |
| `%y` | 2-digit year | 26 |
| `%m` | Month (01-12) | 01 |
| `%B` | Month name | January |
| `%b` | Month abbrev | Jan |
| `%d` | Day (01-31) | 16 |
| `%e` | Day (1-31) | 16 |
| `%A` | Weekday name | Thursday |
| `%a` | Weekday abbrev | Thu |
| `%H` | Hour (00-23) | 14 |
| `%I` | Hour (01-12) | 02 |
| `%M` | Minute (00-59) | 30 |
| `%S` | Second (00-59) | 45 |
| `%p` | AM/PM | PM |
| `%z` | Timezone offset | +0800 |
| `%Z` | Timezone name | CST |
| `%s` | Epoch seconds | 1768601400 |

### Common Patterns

```spl
| ISO 8601
| eval iso = strftime(_time, "%Y-%m-%dT%H:%M:%S%z")

| Human readable
| eval readable = strftime(_time, "%B %d, %Y at %I:%M %p")

| Date only
| eval date = strftime(_time, "%Y-%m-%d")

| Time only
| eval time = strftime(_time, "%H:%M:%S")
```

---

## Parsing Time (strptime)

Convert string to epoch timestamp.

### Syntax

```spl
| eval epoch = strptime(time_field, "<format>")
```

### Examples

```spl
| Parse ISO timestamp
| eval parsed = strptime(timestamp, "%Y-%m-%dT%H:%M:%S")

| Parse custom format
| eval parsed = strptime(log_time, "%d/%b/%Y:%H:%M:%S")

| Parse with timezone
| eval parsed = strptime(ts, "%Y-%m-%d %H:%M:%S %z")
```

### Common Gotcha

Format must match **exactly**. Extra spaces or different separators cause null results.

---

## Relative Time

Calculate time offsets with `relative_time()`.

### Syntax

```spl
| eval new_time = relative_time(<epoch_time>, "<modifier>")
```

### Modifiers

| Modifier | Description |
|----------|-------------|
| `-1d` | 1 day ago |
| `+1h` | 1 hour from now |
| `-7d@d` | 7 days ago, snap to day start |
| `@h` | Snap to hour start |
| `@d` | Snap to day start |
| `@w0` | Snap to week start (Sunday) |
| `@mon` | Snap to month start |

### Time Units

| Unit | Description |
|------|-------------|
| `s` | Seconds |
| `m` | Minutes |
| `h` | Hours |
| `d` | Days |
| `w` | Weeks |
| `mon` | Months |
| `y` | Years |

### Examples

```spl
| Start of today
| eval today_start = relative_time(now(), "@d")

| 24 hours ago
| eval yesterday = relative_time(now(), "-24h")

| Start of this week
| eval week_start = relative_time(now(), "@w0")

| Same time yesterday
| eval yesterday_this_time = relative_time(_time, "-1d")
```

---

## Time Calculations

### Duration

```spl
| Calculate duration in seconds
| eval duration = latest_time - earliest_time

| Convert to human readable
| eval duration_str = tostring(duration, "duration")
```

### Age

```spl
| How old is this event?
| eval age_hours = round((now() - _time) / 3600, 1)
| eval age_days = round((now() - _time) / 86400, 1)
```

### Time Comparisons

```spl
| Events from last hour
| where _time > relative_time(now(), "-1h")

| Events from same hour
| eval event_hour = strftime(_time, "%H")
| where event_hour = strftime(now(), "%H")
```

---

## Time Zone Handling

```spl
| Convert to UTC
| eval utc_time = _time - (timezone_offset * 3600)

| Get timezone offset
| eval tz = strftime(_time, "%z")
```

---

## bin (bucket) for Time

Group events into time buckets.

```spl
| Hourly buckets
| bin _time span=1h

| 15-minute buckets
| bin _time span=15m

| Custom alignment
| bin _time span=1d aligntime=@d
```

---

## Summary Table

| Task | Function |
|------|----------|
| Current time | `now()` |
| Event time | `time()` or `_time` |
| Format to string | `strftime(time, format)` |
| Parse from string | `strptime(str, format)` |
| Time offset | `relative_time(time, modifier)` |
| Group by time | `bin` command |

---

## Common Mistakes

| Mistake | Problem | Fix |
|---------|---------|-----|
| Wrong format in strptime | Returns null | Match format exactly |
| Forgetting timezone | Wrong calculations | Use %z or %Z |
| Using _time directly | It's already epoch | Just use it |
| relative_time string | Wrong modifier | Use quotes: "-1d" |

---

## Related Topics

- [../commands/aggregation-and-statistics.md](../commands/aggregation-and-statistics.md) - timechart, bin
- [eval-functions.md](eval-functions.md) - tostring duration format
- [stats-aggregations.md](stats-aggregations.md) - earliest/latest
