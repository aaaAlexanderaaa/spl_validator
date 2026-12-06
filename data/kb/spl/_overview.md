# SPL Knowledge Base

> **Search Processing Language** for Splunk Enterprise 10.0

This knowledge base provides comprehensive reference materials for SPL, organized by problem domain.

---

## Quick Navigation

### I need to...

| Problem | Go To |
|---------|-------|
| Understand how SPL works | [fundamentals/](fundamentals/) |
| Find the right command | [commands/](commands/) |
| Use functions in eval/stats | [functions/](functions/) |
| See proven patterns | [patterns/](patterns/) |
| Make my search faster | [performance/](performance/) |
| Fix an error | [troubleshooting/](troubleshooting/) |

---

## Fundamentals

- **Search Execution Model** - How Splunk processes a search
- **Data Types and Fields** - Field types, internal fields, extraction
- **Pipeline Semantics** - How the pipe operator works

## Commands

### By Category

| Category | Commands |
|----------|----------|
| **Filtering** | search, where, dedup, head, tail |
| **Aggregation** | stats, chart, timechart, top, rare, tstats |
| **Enrichment** | lookup, join, append, transaction |
| **Field Work** | eval, rex, fields, table, rename |
| **Output** | outputlookup, collect, sendemail |

### By Type

| Type | Description | Examples |
|------|-------------|----------|
| **Distributable Streaming** | Run on indexers | eval, fields, where |
| **Centralized Streaming** | Run on search head, order matters | head, streamstats |
| **Transforming** | Aggregate data | stats, chart, top |
| **Generating** | Create data | search, makeresults, rest |

## Functions

- **Eval Functions** - 47+ calculation functions
- **Stats Functions** - 25 aggregation functions
- **Multivalue Functions** - 12 MV manipulation functions
- **Time Functions** - Date/time parsing and formatting

## Performance

- **Search Modes** - Fast, Smart, Verbose
- **Acceleration** - Data models, report acceleration, tstats
- **limits.conf** - Key defaults and tuning

---

## Research Source

All content synthesized from Phase 0 research:
- KR 1.1-1.3: Commands
- KR 2.1-2.4: Functions  
- KR 3.1-3.4: Grammar
- KR 4.1-4.2: Limits/Performance
