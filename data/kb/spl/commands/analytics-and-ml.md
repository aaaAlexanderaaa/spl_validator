# Analytics and Machine Learning Commands

Commands for clustering, pattern analysis, forecasting, trend detection, and anomaly identification.

---

## cluster

Clusters similar events together based on text similarity. Fast method designed for event text (`_raw`).

> **Problem Solved**: "I need to group similar events for pattern analysis"

### Syntax

```spl
cluster [t=<num>] [delims=<string>] [showcount=<bool>] [countfield=<field>]
        [labelfield=<field>] [field=<field>] [labelonly=<bool>]
        [match=termlist|termset|ngramset]
```

### Optional Arguments

| Argument | Default | Description |
|----------|---------|-------------|
| `t=<num>` | `0.8` | Similarity threshold (0.0-1.0). Higher = more similar required |
| `delims=<string>` | non-alphanumeric | Characters used to tokenize text |
| `showcount=<bool>` | `false` | Show cluster size for each result |
| `countfield=<field>` | `cluster_count` | Field name for cluster size |
| `labelfield=<field>` | `cluster_label` | Field name for cluster number |
| `field=<field>` | `_raw` | Field to analyze |
| `labelonly=<bool>` | `false` | Keep all events, just add labels |
| `match=` | `termlist` | Similarity method: `termlist` (ordered), `termset` (unordered), `ngramset` (character n-grams) |

### Examples

**Basic clustering of syslog events:**
```spl
sourcetype=syslog | cluster
```

**Find 20 largest clusters with high similarity:**
```spl
... | cluster t=0.9 showcount=true | sort - cluster_count | head 20
```

**Label events without removing duplicates:**
```spl
... | cluster labelonly=true
```

### Gotchas

> [!NOTE]
> `ngramset` is significantly slower on large field values—best for short, non-textual fields like `punct`.

---

## kmeans

Performs k-means clustering on numerical fields, grouping events into k clusters.

> **Problem Solved**: "I need to segment events into distinct groups based on numeric attributes"

### Syntax

```spl
kmeans [k=<int>[-<int>]] [reps=<int>] [maxiters=<int>] [t=<num>]
       [cfield=<field>] [dt=<distance-type>] [showcentroid=<bool>]
       [<field-list>]
```

### Optional Arguments

| Argument | Default | Description |
|----------|---------|-------------|
| `k=<int>[-<int>]` | `2` | Number of clusters (or range for comparison) |
| `reps=<int>` | `10` | Repetitions with random starting clusters |
| `maxiters=<int>` | `10000` | Maximum iterations before failing |
| `t=<num>` | `0` | Convergence tolerance |
| `cfield=<field>` | `CLUSTERNUM` | Field name for cluster number |
| `dt=<type>` | `L2NORM` | Distance: `l1norm`/`cityblock`, `l2norm`/`sqeuclidean`, `cosine` |
| `showcentroid=<bool>` | `true` | Include cluster centroids in results |

### Examples

**Default clustering on all numeric fields:**
```spl
... | kmeans
```

**4 clusters based on time components:**
```spl
... | kmeans k=4 date_hour date_minute
```

**Compare cluster counts 2-5:**
```spl
... | kmeans k=2-5 showcentroid=false
```

---

## predict

Forecasts future values for time-series data using Kalman filtering algorithms.

> **Problem Solved**: "I need to forecast future values from time series data"

### Syntax

```spl
predict <field-list> [AS <alias>] [algorithm=LL|LLT|LLP|LLP5|LLB|BiLL]
        [future_timespan=<num>] [holdback=<num>] [period=<num>]
        [upper<int>=<field>] [lower<int>=<field>] [correlate=<field>]
```

### Prerequisites

> [!IMPORTANT]
> The `predict` command must be preceded by `timechart`.

### Optional Arguments

| Argument | Default | Description |
|----------|---------|-------------|
| `algorithm=` | `LLP5` | Prediction algorithm (see below) |
| `future_timespan=<num>` | `5` | Number of future predictions |
| `holdback=<num>` | `0` | Data points to exclude from end (for validation) |
| `period=<num>` | auto | Periodicity of data (for LLP/LLP5) |
| `upper<int>=<field>` | `upper95()` | Upper confidence interval (0-100) |
| `lower<int>=<field>` | `lower95()` | Lower confidence interval (0-100) |
| `correlate=<field>` | - | Required for LLB algorithm |

### Algorithms

| Algorithm | Type | Description |
|-----------|------|-------------|
| `LL` | Univariate | Simple local level (random walk) |
| `LLT` | Univariate | Local level + trend |
| `LLP` | Univariate | Local level + periodicity |
| `LLP5` | Univariate | Combines LLT and LLP (default) |
| `LLB` | Bivariate | Predicts one field from another |
| `BiLL` | Bivariate | Predicts both fields simultaneously |

### Examples

**Basic prediction with defaults:**
```spl
... | timechart span=1m count AS foo | predict foo
```

**Custom confidence intervals and holdback:**
```spl
... | timechart span=1m count AS foo | predict foo AS foobar algorithm=LL upper90=high lower97=low future_timespan=10 holdback=20
```

**Bivariate prediction:**
```spl
... | timechart span=1m count(x) AS foo1 count(y) AS foo2 | predict foo2 AS foobar algorithm=LLB correlate=foo1 holdback=100
```

---

## trendline

Computes moving averages of fields for trend analysis.

> **Problem Solved**: "I need to smooth time-series data to identify trends"

### Syntax

```spl
trendline (<trend_type><period>(<field>) [AS <field>])+
```

### Trend Types

| Type | Full Name | Description |
|------|-----------|-------------|
| `sma` | Simple Moving Average | Equal weight to all periods |
| `ema` | Exponential Moving Average | More weight to recent values |
| `wma` | Weighted Moving Average | Linear weight increase to recent |

### Examples

**5-period SMA and 10-period EMA:**
```spl
... | trendline sma5(foo) AS smoothed_foo ema10(bar)
```

**Smooth CPU usage:**
```spl
... | timechart avg(cpu) | trendline wma20(avg(cpu)) AS trend
```

> [!NOTE]
> Period must be between 2 and 10000.

---

## outlier

Removes or transforms outlying numerical values based on inter-quartile range (IQR).

> **Problem Solved**: "I need to remove or cap extreme values that skew analysis"

### Syntax

```spl
outlier [action=remove|transform] [param=<num>] [uselower=<bool>] [mark=<bool>] [<field-list>]
```

### Optional Arguments

| Argument | Default | Description |
|----------|---------|-------------|
| `action=` | `transform` | `remove` deletes field; `transform` caps value |
| `param=<num>` | `2.5` | Multiplier for IQR threshold |
| `uselower=<bool>` | `false` | Also detect low outliers |
| `mark=<bool>` | `false` | Prefix transformed values with "000" |

### Examples

**Remove all outlying values:**
```spl
... | outlier action=remove
```

**Transform outliers in timechart:**
```spl
404 host="webserver" | timechart avg(cpu_seconds) by host | outlier action=tf
```

---

## anomalies

Computes an "unexpectedness" score for events based on comparison to recent events.

> **Problem Solved**: "I need to find unusual events compared to normal patterns"

### Syntax

```spl
anomalies [threshold=<num>] [labelonly=<bool>] [normalize=<bool>]
          [maxvalues=<int>] [field=<field>] [denylist=<filename>]
          [denylistthreshold=<num>] [BY <field-list>]
```

### Optional Arguments

| Argument | Default | Description |
|----------|---------|-------------|
| `threshold=<num>` | `0.01` | Unexpectedness threshold for filtering |
| `labelonly=<bool>` | `false` | Keep all events, just add score |
| `normalize=<bool>` | `true` | Normalize numeric values |
| `maxvalues=<int>` | - | Number of previous events to compare |
| `field=<field>` | `_raw` | Field to analyze |
| `denylist=<filename>` | - | CSV of uninteresting patterns |
| `BY <field-list>` | - | Analyze each group separately |

### Examples

**Filter to anomalous events only:**
```spl
... | anomalies
```

**Sort by most unexpected, with denylist:**
```spl
... | anomalies denylist=boringevents | sort -unexpectedness
```

**Find unusual transactions:**
```spl
... | transaction maxpause=2s | anomalies
```

---

## anomalousvalue

Identifies values that are anomalous by frequency or standard deviation from mean.

> **Problem Solved**: "I need to find statistically unusual field values"

### Syntax

```spl
anomalousvalue [minsupcount=<int>] [maxanofreq=<num>] [minsupfreq=<num>]
               [minnormfreq=<num>] [action=annotate|filter|summary]
               [pthresh=<num>] [<field-list>]
```

### Actions

| Action | Description |
|--------|-------------|
| `annotate` | Add anomaly score fields (`Anomaly_Score_Num`, `Anomaly_Score_Cat`) |
| `filter` | Keep only events with anomalous values |
| `summary` | Generate anomaly statistics table |

### Examples

**Filter to anomalous values:**
```spl
... | anomalousvalue action=filter pthresh=0.02
```

---

## anomalydetection

Unified anomaly detection using histogram, zscore, or IQR methods.

> **Problem Solved**: "I need flexible anomaly detection with multiple algorithms"

### Syntax

```spl
anomalydetection [method=histogram|zscore|iqr] [action=...] [pthresh=<num>]
                 [cutoff=<num>] [<field-list>]
```

### Methods

| Method | Based On | Description |
|--------|----------|-------------|
| `histogram` | Naive Bayes | Probability from field value histograms |
| `zscore` | anomalousvalue | Standard deviation based |
| `iqr` | outlier | Inter-quartile range based |

### Examples

**Default histogram method:**
```spl
... | anomalydetection
```

**Equivalent to anomalousvalue:**
```spl
... | anomalydetection method=zscore action=filter pthresh=0.05
```

**Equivalent to outlier:**
```spl
... | anomalydetection method=iqr action=tf param=4 uselower=true mark=true
```

---

## x11

Removes seasonal fluctuations using the X11 seasonal decomposition method.

> **Problem Solved**: "I need to remove seasonality from time series data"

### Syntax

```spl
x11 [mult|add][<period>](<field>) [AS <field>]
```

### Options

- **Type**: `mult` (multiplicative, default) or `add` (additive)
- **Period**: Integer 5-1000 (auto-computed if not specified)

### Examples

**Default multiplicative decomposition:**
```spl
... | x11 foo AS fubar
```

**24-period multiplicative:**
```spl
... | x11 24(foo) AS fubar
```

**Additive with 12-period:**
```spl
... | x11 add12(foo) AS fubar
```

---

## Related Topics

- [Geographic Commands](geographic-commands.md) - Spatial clustering with `geostats`
- [Aggregation and Statistics](aggregation-and-statistics.md) - `stats`, `timechart`
