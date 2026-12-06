# Regex Patterns (Splunk 10.0)

> **Problem Solved**: How do I use regular expressions for field extraction and filtering?
> **Source**: archive/11_spl_regex.md

---

## Regex Engine

Splunk uses **PCRE (Perl Compatible Regular Expressions)**. Test patterns at regex101.com (select PCRE flavor).

---

## Quick Reference

### Character Classes

| Pattern | Matches | Example |
|---------|---------|---------|
| `.` | Any character (except newline) | `a.c` → "abc", "aXc" |
| `\d` | Digit [0-9] | `\d+` → "123" |
| `\D` | Non-digit | `\D+` → "abc" |
| `\w` | Word char [a-zA-Z0-9_] | `\w+` → "var_1" |
| `\W` | Non-word char | `\W+` → "!@#" |
| `\s` | Whitespace | `\s+` → "   " |
| `\S` | Non-whitespace | `\S+` → "text" |
| `[abc]` | Character class | `[aeiou]` → vowels |
| `[^abc]` | Negated class | `[^0-9]` → non-digits |

### Anchors

| Pattern | Meaning |
|---------|---------|
| `^` | Start of line/string |
| `$` | End of line/string |
| `\b` | Word boundary |

### Quantifiers

| Pattern | Matches |
|---------|---------|
| `*` | 0 or more (greedy) |
| `+` | 1 or more (greedy) |
| `?` | 0 or 1 |
| `{n}` | Exactly n times |
| `{n,m}` | n to m times |
| `*?`, `+?` | Non-greedy versions |

---

## SPL Commands Using Regex

### rex - Field Extraction

**Syntax**: `| rex [field=<field>] "<regex>"`

Named groups `(?<fieldname>pattern)` become fields:

```spl
| Extract IP and port
| rex "(?<src_ip>\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}):(?<src_port>\d+)"

| Extract from specific field
| rex field=message "user=(?<username>\w+)"

| Multiple matches
| rex max_match=0 "tag=(?<tags>\w+)"
```

### rex mode=sed - Substitution

```spl
| Mask passwords
| rex mode=sed field=message "s/password=\S+/password=REDACTED/g"

| Reformat dates
| rex mode=sed "s/(\d{2})\/(\d{2})\/(\d{4})/\3-\1-\2/g"
```

### regex - Filter Events

```spl
| Keep matching events
| regex _raw="error|ERROR|Error"

| Exclude matching events
| regex _raw!="debug|DEBUG"
```

### match() - Boolean Check

```spl
| eval is_error = if(match(status, "^5\d{2}$"), "yes", "no")
| where match(user_agent, "(?i)bot|crawler|spider")
```

### replace() - Substitution

```spl
| eval masked = replace(ssn, "(\d{3})-\d{2}-(\d{4})", "\1-XX-\2")
| eval domain = replace(email, ".*@", "")
```

---

## Capturing Groups

### Named Groups (Field Extraction)

| Syntax | Purpose |
|--------|---------|
| `(?<name>pattern)` | Capture as field `name` |
| `(?P<name>pattern)` | Alternative syntax |

```spl
| rex "(?<method>GET|POST)\s+(?<uri>/\S+)"
```

### Non-Capturing Groups

Use `(?:pattern)` for grouping without capture:

```spl
| For optional protocol matching without creating field
| rex "(?:https?://)?(?<domain>[\w.-]+)"
```

### Backreferences

Use `\1`, `\2` in replacement:

```spl
| eval swapped = replace(text, "(\w+)\s+(\w+)", "\2 \1")
```

---

## Modifiers

| Modifier | Effect |
|----------|--------|
| `(?i)` | Case-insensitive |
| `(?s)` | Single-line (`.` matches newline) |
| `(?m)` | Multi-line (`^$` match line boundaries) |

```spl
| Case-insensitive match
| rex "(?i)(?<status>error|warning|info)"
```

---

## Common Patterns Library

### Network

| Pattern | Use |
|---------|-----|
| `\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}` | IPv4 address |
| `(?:\d{1,3}\.){3}\d{1,3}` | IPv4 (optimized) |
| `\d{1,5}` | Port number |
| `[0-9A-Fa-f:]+` | IPv6 (simplified) |

### Logging

| Pattern | Use |
|---------|-----|
| `\d{4}-\d{2}-\d{2}` | ISO date (YYYY-MM-DD) |
| `\d{2}:\d{2}:\d{2}` | Time (HH:MM:SS) |
| `(?:DEBUG\|INFO\|WARN\|ERROR\|FATAL)` | Log levels |
| `\d{2}/\w{3}/\d{4}` | Apache date |

### Security

| Pattern | Use |
|---------|-----|
| `[\w.+-]+@[\w.-]+\.\w{2,}` | Email address |
| `[A-Fa-f0-9]{32}` | MD5 hash |
| `[A-Fa-f0-9]{40}` | SHA-1 hash |
| `[A-Fa-f0-9]{64}` | SHA-256 hash |
| `[A-Za-z0-9+/]+={0,2}` | Base64 |

---

## Performance Tips

| Practice | Why |
|----------|-----|
| Use non-capturing groups `(?:...)` | Reduces memory |
| Anchor patterns with `^` or `$` | Reduces backtracking |
| Avoid lookahead/lookbehind | Known Splunk issues |
| Be specific in character classes | Faster matching |
| Test patterns externally | Use regex101.com (PCRE) |

---

## Common Mistakes

| Mistake | Problem | Fix |
|---------|---------|-----|
| Unescaped special chars | `.` matches anything | Use `\.` for literal dot |
| Missing named group | No field created | Add `(?<name>...)` |
| Greedy quantifier | Over-matching | Use `*?` or `+?` |
| Lookaround usage | Search freezes | Use alternative patterns |
| Wrong escaping | Pattern fails | Double-escape in SPL: `\\d` |

---

## Related Topics

- [../commands/field-manipulation.md](../commands/field-manipulation.md) - rex command details
- [../functions/eval-functions.md](../functions/eval-functions.md) - match(), replace() functions
- [../troubleshooting/common-errors.md](../troubleshooting/common-errors.md) - Regex errors
