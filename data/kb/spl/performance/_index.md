# Performance Index (Splunk 10.0)

> **Problem Solved**: My searches are slow - where can I find help?

---

## Performance Topics

| Topic | Use Case |
|-------|----------|
| [Optimization Techniques](optimization-techniques.md) | Make searches faster |
| [Command Cost Cheat Sheet](command-costs.md) | Know what’s expensive (and alternatives) |
| [Limits and Constraints](limits-and-constraints.md) | Understand system limits |
| [Anti-Patterns](anti-patterns.md) | Avoid common mistakes |

---

## Quick Wins

### 1. Filter Early

```spl
| Good: Filter in search
index=web status=500 | stats count BY host

| Bad: Filter late
index=web | where status=500 | stats count BY host
```

### 2. Limit Fields

```spl
| Return only needed fields
index=web | fields _time, host, status | stats count BY host
```

### 3. Use tstats

```spl
| 10-100x faster with data models
| tstats count FROM datamodel=Web BY Web.host
```

### 4. Control Time Range

Smaller time range = faster search.

---

## Key Limits

| Setting | Default |
|---------|---------|
| Subsearch maxout | 10,000 |
| Stats memory | 200 MB |
| Search concurrency | 6 base |
