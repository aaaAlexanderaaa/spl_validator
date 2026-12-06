# JSON Functions

Functions for creating, manipulating, and extracting data from JSON objects and arrays within SPL.

---

## JSON Creation Functions

### json_object

Creates a JSON object from key-value pairs.

```spl
json_object(<key1>, <value1>, <key2>, <value2>, ...)
```

**Example:**
```spl
| eval obj = json_object("name", "John", "age", 25)
```
Result: `{"name": "John", "age": 25}`

---

### json_array

Creates a JSON array from a list of values.

```spl
json_array(<value1>, <value2>, ...)
```

**Example:**
```spl
| eval arr = json_array("john", "arun", "maria")
```
Result: `["john", "arun", "maria"]`

---

## JSON Extraction Functions

### json_extract

Extracts a value from a JSON object by path. Returns `null` if key not found.

```spl
json_extract(<json>, <path1>, [<path2>, ...])
```

**Example:**
```spl
| eval job = json_extract(jobs, "chris")
```

> [!NOTE]
> Path uses dot notation for nested objects: `"person.name.first"`

---

### json_extract_exact

Extracts a value treating the path as a literal key (dots are not path separators).

```spl
json_extract_exact(<json>, <key>)
```

**Example:**
```spl
| eval val = json_extract_exact(json_object("john.smith", 1), "john.smith")
```
Result: `1` (treats "john.smith" as a single key, not nested path)

---

### json_keys

Returns a JSON array of all keys in a JSON object.

```spl
json_keys(<json>)
```

**Example:**
```spl
| eval keys = json_keys(bridges)
```
Result: `["golden_gate", "bay_bridge", "dumbarton"]`

---

### json_entries

Returns a JSON array of key-value pair objects.

```spl
json_entries(<json>)
```

**Example:**
```spl
| eval entries = json_entries(person)
```
Result: `[{"key": "name", "value": "John"}, {"key": "age", "value": 25}]`

---

## JSON Modification Functions

### json_set

Sets or updates a value in a JSON object by path.

```spl
json_set(<json>, <path>, <value>)
```

**Example:**
```spl
| eval updated = json_set(jobs, "chris", "teacher")
```

---

### json_set_exact

Sets a value treating the path as a literal key (dots not interpreted as path separators).

```spl
json_set_exact(<json>, <key>, <value>)
```

**Example:**
```spl
| eval obj = json_set_exact(my_object, "name.first", "maria")
```
Creates key `"name.first"` as a literal string.

---

### json_delete

Removes a key and its value from a JSON object.

```spl
json_delete(<json>, <key>)
```

**Example:**
```spl
| eval cleaned = json_delete(object, "age")
```

---

### json_append

Appends a value to an array stored under a key in a JSON object.

```spl
json_append(<json>, <key>, <value>)
```

**Example:**
```spl
| eval updated = json_append(my_array, "foo", "bar")
```

---

### json_extend

Flattens and appends an array to an existing array in a JSON object (like Python's `extend`).

```spl
json_extend(<json>, <key>, <array>)
```

**Example:**
```spl
| eval extended = json_extend(my_object, "my_array", json_array(3, 4))
```
If `my_array` was `[1, 2]`, becomes `[1, 2, 3, 4]`.

---

## JSON Validation Functions

### json_valid

Returns `true` if the value can be parsed as valid JSON, otherwise `false`.

```spl
json_valid(<value>)
```

**Example:**
```spl
| eval is_json = json_valid(inventory)
```

---

### json

Attempts to parse a value as JSON. Returns the parsed value or `null` if invalid.

```spl
json(<value>)
```

**Example:**
```spl
| eval parsed = json(raw_field)
```

---

### json_has_key

Checks if a key exists in a JSON object (follows path notation).

```spl
json_has_key(<json>, <path>)
```

---

### json_has_key_exact

Checks if a literal key exists (dots not interpreted as path).

```spl
json_has_key_exact(<json>, <key>)
```

**Example:**
```spl
| eval exists = json_has_key_exact(json_object("john.smith", 1), "john.smith")
```
Result: `true`

---

## Conversion Functions

### json_array_to_mv

Converts a JSON array to a Splunk multivalue field.

```spl
json_array_to_mv(<json_array>)
```

**Example:**
```spl
| eval mv_field = json_array_to_mv(json_array("hello", "world"))
```
Result: multivalue field with values `hello` and `world`

---

### mv_to_json_array

Converts a Splunk multivalue field to a JSON array.

```spl
mv_to_json_array(<multivalue_field>)
```

**Example:**
```spl
| eval json_arr = mv_to_json_array(mvappend("hello", "world"))
```
Result: `["hello", "world"]`

---

## Quick Reference

| Function | Purpose | Returns |
|----------|---------|---------|
| `json_object()` | Create JSON object | JSON object |
| `json_array()` | Create JSON array | JSON array |
| `json_extract()` | Get value by path | Value or null |
| `json_extract_exact()` | Get value by literal key | Value or null |
| `json_keys()` | Get all keys | JSON array |
| `json_entries()` | Get key-value pairs | Array of objects |
| `json_set()` | Set value by path | Modified JSON |
| `json_set_exact()` | Set value by literal key | Modified JSON |
| `json_delete()` | Remove key | Modified JSON |
| `json_append()` | Append to array | Modified JSON |
| `json_extend()` | Extend array | Modified JSON |
| `json_valid()` | Validate JSON | Boolean |
| `json()` | Parse JSON | Value or null |
| `json_has_key()` | Check key exists | Boolean |
| `json_has_key_exact()` | Check literal key | Boolean |
| `json_array_to_mv()` | JSON array to MV | Multivalue |
| `mv_to_json_array()` | MV to JSON array | JSON array |

---

## Related Topics

- [Eval Functions](eval-functions.md) - General eval functions
- [Multivalue Functions](multivalue-functions.md) - `mvappend`, `mvindex`, etc.
