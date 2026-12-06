# Patterns Index (Splunk 10.0)

> **Problem Solved**: Where can I find proven patterns for common SPL tasks?

---

## Available Patterns

| Pattern | Use Case |
|---------|----------|
| [Correlation Patterns](correlation-patterns.md) | Event correlation across sources/time |
| [Time Series Analysis](time-series-analysis.md) | Trends, baselines, anomaly detection |
| [Security Use Cases](security-use-cases.md) | SOC/threat hunting queries |
| [Regex Patterns](regex-patterns.md) | Regular expressions for extraction/filtering |

---

## Quick Reference

### Correlation

```spl
| Transaction: Group related events
... | transaction session_id maxspan=30m

| Join: Match across searches
... | join user [search index=hr | table user, dept]
```

### Time Series

```spl
| Trend analysis
... | timechart span=1h count
    | predict count

| Rolling average
... | streamstats window=5 avg(value) as rolling_avg
```

### Security

```spl
| Failed logins
... | stats count BY user | where count > 10

| Data exfiltration
... | stats sum(bytes_out) BY src | where bytes > 1000000000
```
