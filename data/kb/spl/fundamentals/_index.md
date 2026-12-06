# SPL Fundamentals

Essential concepts for understanding SPL.

## Contents

| Topic | Problem Solved |
|-------|----------------|
| [Search Execution Model](search-execution-model.md) | How does Splunk execute my search? |
| [Data Types and Fields](data-types-and-fields.md) | What data types does SPL support? |
| [Pipeline Semantics](pipeline-semantics.md) | How does the pipe operator work? |

## Key Concepts

### Search Pipeline
```
events → filter → transform → output
         (search)   (stats)    (table)
```

### Command Types
- **Distributable Streaming**: Run on indexers (eval, where, fields)
- **Centralized Streaming**: Run on search head (head, streamstats)
- **Transforming**: Aggregate data (stats, chart, top)
- **Generating**: Create data (search, makeresults)

### Default Fields
| Field | Description |
|-------|-------------|
| `_time` | Event timestamp |
| `_raw` | Original event text |
| `host` | Source host |
| `source` | Data source |
| `sourcetype` | Data format |
| `index` | Storage index |
