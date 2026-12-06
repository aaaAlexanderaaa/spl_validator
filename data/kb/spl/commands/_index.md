# SPL Commands Reference

Find the right command for your task.

## By Category

### Filtering & Selection
| Command | Purpose |
|---------|---------|
| `search` | Primary event retrieval |
| `where` | Filter events by expression |
| `dedup` | Remove duplicate events |
| `head`/`tail` | First/last N events |

### Aggregation & Statistics
| Command | Purpose |
|---------|---------|
| `stats` | Calculate statistics |
| `chart` | Pivot table statistics |
| `timechart` | Time-series statistics |
| `top`/`rare` | Most/least frequent values |
| `tstats` | High-performance stats (tsidx) |
| `eventstats` | Stats added to events |
| `streamstats` | Running statistics |

### Data Enrichment
| Command | Purpose |
|---------|---------|
| `lookup` | Enrich with lookup table |
| `join` | SQL-style join |
| `append` | Combine search results |
| `transaction` | Group related events |

### Field Manipulation
| Command | Purpose |
|---------|---------|
| `eval` | Calculate new fields |
| `rex` | Extract with regex |
| `fields` | Select fields |
| `rename` | Rename fields |
| `table` | Format as table |

### Output & Actions
| Command | Purpose |
|---------|---------|
| `outputlookup` | Write to lookup |
| `collect` | Write to summary index |
| `sendemail` | Send email |

### Geographic & Mapping
| Command | Purpose |
|---------|---------|
| `iplocation` | IP to location lookup |
| `geostats` | Geographic statistics |
| `geom` | Choropleth map geometry |

### Analytics & ML
| Command | Purpose |
|---------|---------|
| `cluster` | Text event clustering |
| `kmeans` | K-means clustering |
| `predict` | Time-series forecasting |
| `anomalies` | Anomaly detection |
| `trendline` | Moving averages |

### Subsearches
| Command | Purpose |
|---------|---------|
| `map` | Iterate subsearch |
| `format` | Format subsearch output |
| `return` | Return values from subsearch |
| `gentimes` | Generate time ranges |

## Detailed Documentation
- [filtering-and-selection.md](filtering-and-selection.md)
- [aggregation-and-statistics.md](aggregation-and-statistics.md)
- [data-enrichment.md](data-enrichment.md)
- [field-manipulation.md](field-manipulation.md)
- [output-and-formatting.md](output-and-formatting.md)
- [geographic-commands.md](geographic-commands.md)
- [analytics-and-ml.md](analytics-and-ml.md)
- [subsearch-commands.md](subsearch-commands.md)

