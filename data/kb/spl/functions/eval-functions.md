# Eval Functions Reference (Splunk 10.0)

> **Problem Solved**: What functions are available for calculations within eval?
> **Source**: KR 2.1

---

## Overview

Eval functions are used in:
- `eval` command: `| eval field = function(...)`
- `where` command: `| where function(...)`
- `case`/`if` expressions

---

## Mathematical Functions

| Function | Signature | Description |
|----------|-----------|-------------|
| `abs(num)` | `abs(<num>)` | Absolute value |
| `ceil(num)` | `ceil(<num>)` | Round up to integer |
| `floor(num)` | `floor(<num>)` | Round down to integer |
| `round(num, prec)` | `round(<num>, <precision>)` | Round to precision (default: 0) |
| `sqrt(num)` | `sqrt(<num>)` | Square root |
| `pow(num, exp)` | `pow(<num>, <exp>)` | Power (num^exp) |
| `exp(num)` | `exp(<num>)` | e^num |
| `ln(num)` | `ln(<num>)` | Natural logarithm |
| `log(num, base)` | `log(<num>, <base>)` | Logarithm (default base 10) |
| `sum(values...)` | `sum(<x>, <y>, ...)` | Sum values (supports MV fields) |
| `avg(values...)` | `avg(<x>, <y>, ...)` | Average (mean) of values |
| `min(values...)` | `min(<x>, <y>, ...)` | Minimum of values |
| `max(values...)` | `max(<x>, <y>, ...)` | Maximum of values |
| `pi()` | `pi()` | Pi constant (3.14159265358) |
| `sigfig(num)` | `sigfig(<num>)` | Round to significant figures |
| `exact(expr)` | `exact(<expression>)` | High precision calculation |

### Examples

```spl
| eval bytes_mb = round(bytes / 1024 / 1024, 2)
| eval distance = sqrt(pow(x2-x1, 2) + pow(y2-y1, 2))
| eval log_value = log(count, 2)  ``` log base 2
```

---

## String Functions

| Function | Signature | Description |
|----------|-----------|-------------|
| `len(str)` | `len(<str>)` | String length |
| `lower(str)` | `lower(<str>)` | Lowercase |
| `upper(str)` | `upper(<str>)` | Uppercase |
| `substr(str, start, len)` | `substr(<str>, <start>, <len>)` | Substring (1-indexed) |
| `trim(str, chars)` | `trim(<str>, <chars>)` | Trim characters (default: whitespace) |
| `ltrim(str, chars)` | `ltrim(<str>, <chars>)` | Trim left |
| `rtrim(str, chars)` | `rtrim(<str>, <chars>)` | Trim right |
| `replace(str, regex, repl)` | `replace(<str>, <regex>, <repl>)` | Regex replace |
| `.` (concat) | `str1 . str2` | Concatenate strings |
| `+` (concat) | `str1 + str2` | Concatenate (if both strings) |
| `urldecode(url)` | `urldecode(<url>)` | Decode URL encoding |

### Examples

```spl
| eval full_name = upper(first) . " " . lower(last)
| eval domain = substr(email, match(email, "@")+1, len(email))
| eval clean = trim(value, " \t\n")
| eval masked = replace(message, "\d{4}-\d{4}", "XXXX-XXXX")
```

### Substring Indexing

- 1-indexed (first char = 1)
- Negative start: count from end
- Missing length: to end of string

---

## Conditional Functions

| Function | Signature | Description |
|----------|-----------|-------------|
| `if(cond, true, false)` | `if(<cond>, <true_val>, <false_val>)` | If-then-else |
| `case(cond1, val1, ...)` | `case(<c1>, <v1>, <c2>, <v2>, ...)` | First true condition's value |
| `coalesce(values...)` | `coalesce(<val1>, <val2>, ...)` | First non-null value |
| `nullif(val1, val2)` | `nullif(<val1>, <val2>)` | NULL if equal |
| `validate(cond1, msg1, ...)` | `validate(<c1>, <m1>, ...)` | First FALSE condition's message |
| `in(val, list...)` | `in(<val>, <v1>, <v2>, ...)` | Value in list |

### Patterns

```spl
| Simple if-else
| eval status = if(code >= 400, "error", "ok")

| Nested if (use case instead)
| eval severity = if(code >= 500, "critical",
                     if(code >= 400, "warning", "info"))

| case (cleaner than nested if)
| eval severity = case(
        code >= 500, "critical",
        code >= 400, "warning",
        code >= 300, "redirect",
        1=1, "ok")    ``` default case

| First non-null
| eval user = coalesce(username, user_id, "unknown")

| Check membership
| eval is_admin = if(in(role, "admin", "superuser", "root"), "yes", "no")
```

### case() vs if()

| Use Case | Function |
|----------|----------|
| 2 options | `if()` |
| 3+ options | `case()` |
| Default value | `case(..., 1=1, "default")` |

---

## Conversion Functions

| Function | Signature | Description |
|----------|-----------|-------------|
| `tonumber(str, base)` | `tonumber(<str>, <base>)` | String to number |
| `tostring(val, format)` | `tostring(<val>, <format>)` | Value to string |
| `toint(val)` | `toint(<val>)` | Convert to integer |
| `todouble(val)` | `todouble(<val>)` | Convert to double |
| `printf(fmt, args...)` | `printf(<format>, <args>...)` | C-style formatting |
| `ipmask(mask, ip)` | `ipmask(<mask>, <ip>)` | Apply subnet mask |

### tostring Formats

| Format | Description |
|--------|-------------|
| `"hex"` | Hexadecimal |
| `"commas"` | Thousands separators |
| `"duration"` | Time duration (HH:MM:SS) |

### Examples

```spl
| eval num = tonumber("ff", 16)   ``` 255
| eval formatted = tostring(bytes, "commas")   ``` "1,234,567"
| eval duration_str = tostring(seconds, "duration")   ``` "01:23:45"
| eval ip_network = ipmask("255.255.255.0", src_ip)
```

---

## Informational Functions

| Function | Signature | Description |
|----------|-----------|-------------|
| `isnull(val)` | `isnull(<val>)` | Is null |
| `isnotnull(val)` | `isnotnull(<val>)` | Is not null |
| `isnum(val)` | `isnum(<val>)` | Is number |
| `isint(val)` | `isint(<val>)` | Is integer |
| `isstr(val)` | `isstr(<val>)` | Is string |
| `isbool(val)` | `isbool(<val>)` | Is boolean |
| `typeof(val)` | `typeof(<val>)` | Returns type name |
| `true()` | `true()` | Boolean TRUE |
| `false()` | `false()` | Boolean FALSE |

### Examples

```spl
| Filter null values
| where isnotnull(user)

| Type checking
| eval val_type = typeof(value)

| Null-safe comparison
| where isnotnull(field) AND field > 100
```

---

## Cryptographic Functions

| Function | Signature | Description |
|----------|-----------|-------------|
| `md5(str)` | `md5(<str>)` | MD5 hash |
| `sha1(str)` | `sha1(<str>)` | SHA-1 hash |
| `sha256(str)` | `sha256(<str>)` | SHA-256 hash |
| `sha512(str)` | `sha512(<str>)` | SHA-512 hash |

```spl
| eval user_hash = sha256(username)
```

---

## Pattern Matching

| Function | Signature | Description |
|----------|-----------|-------------|
| `match(str, regex)` | `match(<str>, <regex>)` | Regex match (bool) |
| `like(str, pattern)` | `like(<str>, <pattern>)` | SQL pattern match |
| `cidrmatch(cidr, ip)` | `cidrmatch(<cidr>, <ip>)` | IP in CIDR range |

### like() Wildcards

- `%` - Any characters (0+)
- `_` - Exactly one character

```spl
| where like(email, "%@company.com")
| where match(message, "error|fail|critical")
| where cidrmatch("10.0.0.0/8", src_ip)
```

---

## Trigonometric Functions

| Function | Signature | Description |
|----------|-----------|-------------|
| `cos(x)` | `cos(<num>)` | Cosine (radians) |
| `sin(x)` | `sin(<num>)` | Sine (radians) |
| `tan(x)` | `tan(<num>)` | Tangent (radians) |
| `acos(x)` | `acos(<num>)` | Arc cosine |
| `asin(x)` | `asin(<num>)` | Arc sine |
| `atan(x)` | `atan(<num>)` | Arc tangent |
| `atan2(y, x)` | `atan2(<y>, <x>)` | Arc tangent of y/x |
| `cosh(x)` | `cosh(<num>)` | Hyperbolic cosine |
| `sinh(x)` | `sinh(<num>)` | Hyperbolic sine |
| `tanh(x)` | `tanh(<num>)` | Hyperbolic tangent |
| `acosh(x)` | `acosh(<num>)` | Inverse hyperbolic cosine |
| `asinh(x)` | `asinh(<num>)` | Inverse hyperbolic sine |
| `atanh(x)` | `atanh(<num>)` | Inverse hyperbolic tangent |
| `hypot(x, y)` | `hypot(<x>, <y>)` | Euclidean distance (sqrt(x²+y²)) |

### Examples

```spl
| eval angle_rad = atan2(y, x)
| eval distance = hypot(delta_x, delta_y)
| eval sin_value = sin(theta * pi() / 180)  ``` degrees to radians
```

---

## Bitwise Functions

| Function | Signature | Description |
|----------|-----------|-------------|
| `bit_and(x, y, ...)` | `bit_and(<nums>)` | Bitwise AND |
| `bit_or(x, y, ...)` | `bit_or(<nums>)` | Bitwise OR |
| `bit_xor(x, y, ...)` | `bit_xor(<nums>)` | Bitwise XOR |
| `bit_not(x, mask)` | `bit_not(<x>, <mask>)` | Bitwise NOT |
| `bit_shift_left(x, n)` | `bit_shift_left(<x>, <n>)` | Left shift |
| `bit_shift_right(x, n)` | `bit_shift_right(<x>, <n>)` | Right shift |

> [!NOTE]
> Values must be in range [0, 2^53-1].

### Examples

```spl
| eval flags = bit_and(permissions, 7)
| eval combined = bit_or(flag1, flag2)
| eval doubled = bit_shift_left(value, 1)
```

---

## Additional Functions

| Function | Signature | Description |
|----------|-----------|-------------|
| `searchmatch(search)` | `searchmatch(<search>)` | Matches event against search |
| `spath(json, path)` | `spath(<input>, <path>)` | Extract from JSON/XML |
| `mvreverse(mv)` | `mvreverse(<mv>)` | Reverse multivalue order |
| `random()` | `random()` | Random integer [0, 2^31) |

### Examples

```spl
| eval matches = searchmatch("error OR fail")
| eval name = spath(_raw, "user.name")
| eval reversed = mvreverse(mv_field)
```

---

## Common Mistakes

| Mistake | Problem | Fix |
|---------|---------|-----|
| `AND`/`OR` lowercase | Not recognized | Use UPPERCASE |
| `substr(str, 0, ...)` | Wrong index | Start from 1 |
| Missing case default | Returns NULL | Add `1=1, "default"` |
| `if(field=null, ...)` | Never matches | Use `isnull(field)` |

---

## Related Topics

- [../commands/field-manipulation.md](../commands/field-manipulation.md) - eval command usage
- [stats-aggregations.md](stats-aggregations.md) - Aggregation functions
- [time-functions.md](time-functions.md) - Date/time functions
