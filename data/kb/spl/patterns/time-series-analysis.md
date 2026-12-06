# Time Series Analysis (Splunk 10.0)

> **Problem Solved**: How do I analyze trends, baselines, and anomalies?
> **Source**: KR 1.2, KR 4.2

---

## Overview

Time series analysis includes:
- Trend detection
- Baseline comparisons
- Anomaly detection
- Forecasting

---

## Pattern 1: Time-Based Aggregation

### timechart

```spl
| Events per hour by status
index=web 
| timechart span=1h count BY status

| Average response time per 15 minutes
index=web 
| timechart span=15m avg(response_time)
```

### Span Options

| Value | Meaning |
|-------|---------|
| `1m`, `5m`, `15m` | Minutes |
| `1h`, `4h`, `12h` | Hours |
| `1d`, `7d` | Days |
| `1w`, `1mon` | Weeks, months |
| `auto` | Auto-calculate |

---

## Pattern 2: Rolling Statistics

### streamstats for Windows

```spl
| 5-event rolling average
index=metrics 
| streamstats window=5 avg(value) as rolling_avg

| Rolling sum over last hour
index=metrics 
| streamstats time_window=1h sum(bytes) as hourly_bytes
```

### Cumulative Totals

```spl
| Running total
index=sales 
| streamstats sum(amount) as running_total

| Running total per category
index=sales 
| streamstats sum(amount) as category_total BY category
```

---

## Pattern 3: Compare to Baseline

### Method 1: eventstats

```spl
| Compare to overall average
index=web 
| eventstats avg(response_time) as baseline
| eval deviation = response_time - baseline
| where abs(deviation) > baseline * 2
```

### Method 2: Historical Comparison

```spl
| Compare to same hour yesterday
index=web 
| timechart span=1h count as today
| appendcols 
    [search index=web earliest=-1d@d latest=-1d@d+24h 
    | timechart span=1h count as yesterday]
| eval change_pct = round((today - yesterday) / yesterday * 100, 1)
```

### Method 3: Week-over-Week

```spl
index=web 
| timechart span=1d count as count
| timewrap 1w series=short
| rename *_s1 as this_week, *_s2 as last_week
| eval change = this_week - last_week
```

---

## Pattern 4: Trend Detection

### predict Command

```spl
| Forecast next 24 hours
index=web 
| timechart span=1h count
| predict count as predicted future_timespan=24

| With confidence intervals
index=metrics 
| timechart span=1h avg(cpu)
| predict cpu upper95=upper lower95=lower
```

### Trend Line

```spl
| Linear trend
index=metrics 
| timechart span=1h avg(value)
| trendline sma5(value) as trend
```

### Trendline Functions

| Function | Description |
|----------|-------------|
| `sma<N>` | Simple moving average |
| `ema<N>` | Exponential moving average |
| `wma<N>` | Weighted moving average |

---

## Pattern 5: Anomaly Detection

### Standard Deviation Method

```spl
index=metrics 
| timechart span=1h avg(cpu) as cpu
| eventstats avg(cpu) as mean, stdev(cpu) as std
| eval upper = mean + (3 * std)
| eval lower = mean - (3 * std)
| eval anomaly = if(cpu > upper OR cpu < lower, "yes", "no")
| where anomaly="yes"
```

### anomalydetection Command

```spl
index=metrics 
| timechart span=1h avg(cpu) as cpu
| anomalydetection method=histogram action=annotate cpu
```

### Percentile-Based

```spl
index=web 
| timechart span=5m avg(response_time) as rt
| eventstats perc95(rt) as p95
| where rt > p95
```

---

## Pattern 6: Seasonal Analysis

### Hour of Day Pattern

```spl
index=web 
| eval hour = strftime(_time, "%H")
| stats avg(count) as avg_count BY hour
| sort hour
```

### Day of Week Pattern

```spl
index=web 
| eval day = strftime(_time, "%A")
| stats count BY day
| eval order = case(
    day="Sunday", 0,
    day="Monday", 1,
    ...
    day="Saturday", 6)
| sort order | fields - order
```

### Monthly Pattern

```spl
index=sales 
| eval month = strftime(_time, "%Y-%m")
| stats sum(amount) as revenue BY month
| sort month
```

---

## Pattern 7: Rate of Change

```spl
| Calculate hour-over-hour change
index=metrics 
| timechart span=1h avg(value) as value
| streamstats current=false last(value) as prev_value
| eval change = value - prev_value
| eval change_pct = round(change / prev_value * 100, 1)
```

### Delta Command

```spl
index=metrics 
| timechart span=1h avg(value) as value
| delta value as change
```

---

## Visualization Tips

| Pattern | Best Visualization |
|---------|-------------------|
| Trend over time | Line chart |
| Compare periods | Multi-series line |
| Anomalies | Timeline with markers |
| Distribution | Histogram |
| Seasonal | Heatmap (hour x day) |

---

## Common Mistakes

| Mistake | Problem | Fix |
|---------|---------|-----|
| Small span, long range | Too many data points | Increase span |
| No baseline | Can't detect anomaly | Add eventstats |
| predict on sparse data | Poor prediction | Fill gaps first |
| Compare absolute values | Scale issues | Use percentages |

---

## Related Topics

- [correlation-patterns.md](correlation-patterns.md) - Link time events
- [../commands/aggregation-and-statistics.md](../commands/aggregation-and-statistics.md) - timechart, streamstats
- [../functions/time-functions.md](../functions/time-functions.md) - Time formatting
