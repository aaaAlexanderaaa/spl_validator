# Troubleshooting Index (Splunk 10.0)

> **Problem Solved**: My search doesn't work - where do I start?

---

## Troubleshooting Topics

| Topic | Use Case |
|-------|----------|
| [Common Errors](common-errors.md) | Error message reference |
| [Debugging Techniques](debugging-techniques.md) | Systematic debugging |

---

## Quick Troubleshooting Steps

1. **Check error message** → Look up in [Common Errors](common-errors.md)
2. **Simplify search** → Remove commands until it works
3. **Check time range** → Events exist in range?
4. **Inspect job** → Use Job Inspector
5. **Check logs** → `index=_internal`

---

## Common Quick Fixes

| Problem | Likely Cause | Fix |
|---------|--------------|-----|
| No results | Wrong time range | Expand range |
| Timeout | Too much data | Add filters |
| Wrong count | Subsearch maxout | Limit subsearch |
| Field missing | Not extracted | Check sourcetype |
