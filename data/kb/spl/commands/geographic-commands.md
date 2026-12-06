# Geographic Commands

Commands for working with geographic data, including IP-to-location lookups, spatial statistics, and choropleth map visualizations.

---

## iplocation

Extracts geographic location information from IP addresses using third-party geolocation databases.

> **Problem Solved**: "I need to determine geographic location from IP addresses"

### Syntax

```spl
iplocation [prefix=<string>] [allfields=<bool>] [lang=<string>] <ip-address-fieldname>
```

### Required Arguments

| Argument | Description |
|----------|-------------|
| `<ip-address-fieldname>` | The field containing IP addresses to look up |

### Optional Arguments

| Argument | Default | Description |
|----------|---------|-------------|
| `prefix=<string>` | (none) | Prefix string added to all output field names (e.g., `prefix=geo_` → `geo_City`) |
| `allfields=<bool>` | `false` | If `true`, adds extended fields: `Continent`, `MetroCode`, `Timezone` |
| `lang=<string>` | (none) | Language for output strings (e.g., `lang=es` for Spanish). Use `lang=code` for ISO abbreviations |

### Output Fields

**Default fields** (always added):
- `City` - City name
- `Country` - Country name
- `Region` - State/province/region
- `lat` - Latitude coordinate
- `lon` - Longitude coordinate

**Extended fields** (when `allfields=true`):
- `Continent` - Continent name
- `MetroCode` - Metropolitan area code (US only)
- `Timezone` - Timezone identifier

### Examples

**Basic IP lookup:**
```spl
sourcetype=access_combined_* | iplocation clientip
```

**Include all available fields:**
```spl
sourcetype=access_combined_* | iplocation allfields=true clientip
```

**Add prefix to avoid field name collisions:**
```spl
sourcetype=access_combined_* | iplocation prefix=iploc_ allfields=true clientip
```

**Combine with geostats for map visualization:**
```spl
sourcetype=access_combined_wcookie | iplocation clientip | geostats count by date_hour
```

### Gotchas and Warnings

> [!WARNING]
> Not all IP address ranges have complete location data. Some fields may be empty.

> [!NOTE]
> The command uses the `dbip-city-lite.mmdb` database located in `$SPLUNK_HOME/share/`. You can configure a different MMDB file path in `limits.conf`.

> [!TIP]
> Private/internal IP addresses (10.x.x.x, 192.168.x.x, etc.) will not return location data.

---

## geostats

Generates statistics clustered into geographic bins suitable for rendering on a world map.

> **Problem Solved**: "I need to visualize aggregated statistics on a geographic map"

### Syntax

```spl
geostats [translatetoxy=<bool>] [latfield=<string>] [longfield=<string>] 
         [outputlatfield=<string>] [outputlongfield=<string>]
         [globallimit=<int>] [locallimit=<int>]
         [binspanlat=<float> binspanlong=<float>] [maxzoomlevel=<int>]
         <stats-agg-term>* [BY <field-list>]
```

### Optional Arguments

| Argument | Default | Description |
|----------|---------|-------------|
| `latfield=<field>` | `lat` | Field containing latitude values |
| `longfield=<field>` | `lon` | Field containing longitude values |
| `outputlatfield=<string>` | - | Custom name for output latitude field |
| `outputlongfield=<string>` | - | Custom name for output longitude field |
| `binspanlat=<float>` | `22.5` | Bin size in latitude degrees at lowest zoom |
| `binspanlong=<float>` | `45.0` | Bin size in longitude degrees at lowest zoom |
| `maxzoomlevel=<int>` | `9` | Maximum zoom levels (0 to this value) |
| `globallimit=<int>` | `10` | Max categories per pie chart (0 = unlimited) |
| `locallimit=<int>` | - | Local limit per cluster |
| `translatetoxy=<bool>` | - | Translate coordinates to x/y format |

### Examples

**Basic event clustering with count:**
```spl
... | geostats count
```

**Average rating by gender with custom lat/long fields:**
```spl
... | geostats latfield=eventlat longfield=eventlong avg(rating) by gender
```

**Web access logs with iplocation:**
```spl
sourcetype=access_combined_wcookie | iplocation clientip | geostats count by date_hour
```

### Map Zoom Behavior

Geostats pre-computes statistics at multiple zoom levels for efficient map visualization. At each zoom level, the bin count quadruples (2x in each dimension).

---

## geom

Generates polygon geometry in JSON format for choropleth map visualizations.

> **Problem Solved**: "I need to render choropleth maps with geographic boundaries"

### Syntax

```spl
geom [<featureCollection>] [allFeatures=<bool>] [featureIdField=<string>]
     [gen=<num>] [min_x=<num>] [min_y=<num>] [max_x=<num>] [max_y=<num>]
```

### Optional Arguments

| Argument | Default | Description |
|----------|---------|-------------|
| `<featureCollection>` | - | Name of spatial index (e.g., `geo_us_states`) |
| `allFeatures=<bool>` | `false` | Include all features, even those without matching events |
| `featureIdField=<string>` | `featureId` | Field containing feature identifiers |
| `gen=<num>` | - | Generalization level |
| `min_x/max_x` | `-180/180` | Bounding box X coordinates |
| `min_y/max_y` | `-90/90` | Bounding box Y coordinates |

### Examples

**Default usage (uses featureCollection and featureId fields):**
```spl
... | geom
```

**Specify spatial index explicitly:**
```spl
... | geom "geo_us_states"
```

**Use custom feature ID field:**
```spl
... | geom "geo_us_states" featureIdField="state"
```

**Include all geographic regions (even with no data):**
```spl
... | geom "geo_us_states" allFeatures=true
```

### Prerequisites

> [!IMPORTANT]
> Requires a lookup with `external_type=geo` to be installed.

---

## geomfilter

Filters choropleth map data to a specified bounding box.

> **Problem Solved**: "I need to clip map visualization to a specific geographic area"

### Syntax

```spl
geomfilter [min_x=<num>] [min_y=<num>] [max_x=<num>] [max_y=<num>]
```

### Optional Arguments

| Argument | Default | Description |
|----------|---------|-------------|
| `min_x` | `-180` | X coordinate of bottom-left corner |
| `min_y` | `-90` | Y coordinate of bottom-left corner |
| `max_x` | `180` | X coordinate of top-right corner |
| `max_y` | `90` | Y coordinate of top-right corner |

### Examples

**Default (entire world):**
```spl
... | geomfilter
```

**Clip to specific region:**
```spl
... | geomfilter min_x=-90 min_y=-90 max_x=90 max_y=90
```

---

## Related Topics

- [Aggregation and Statistics](aggregation-and-statistics.md) - `stats`, `chart`, `timechart`
- [Data Enrichment](data-enrichment.md) - `lookup`, `join`
