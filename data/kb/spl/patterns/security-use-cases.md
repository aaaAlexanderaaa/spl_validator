# Security Use Cases (Splunk 10.0)

> **Problem Solved**: What SPL patterns work for common SOC/security scenarios?
> **Source**: KR 1.2, KR 7.1

---

## Authentication Monitoring

### Failed Login Detection

```spl
index=auth action=failed 
| stats count as failures BY user, src_ip
| where failures > 5
| sort - failures
```

### Brute Force Detection

```spl
index=auth action=failed
| bin _time span=5m
| stats count as attempts BY _time, src_ip
| where attempts > 10
| table _time, src_ip, attempts
```

### Unusual Login Times

```spl
index=auth action=success 
| eval hour = tonumber(strftime(_time, "%H"))
| where hour < 6 OR hour > 22
| stats count BY user, hour
```

### Geographic Anomaly

```spl
index=auth action=success 
| iplocation src_ip
| stats values(Country) as countries dc(Country) as country_count BY user
| where country_count > 1
```

---

## Account Compromise Indicators

### Password Spray Detection

```spl
| Many users, same password (same time window)
index=auth action=failed 
| bin _time span=1m
| stats dc(user) as users, count as attempts BY _time, src_ip
| where users > 10 AND users/attempts > 0.8
```

### Credential Stuffing

```spl
| Same user, many IPs
index=auth 
| stats dc(src_ip) as ip_count, values(src_ip) as ips BY user
| where ip_count > 5
```

### First-Time User Activity

```spl
| Earliest time for each user
index=auth 
| stats earliest(_time) as first_seen BY user
| where first_seen > relative_time(now(), "-24h")
```

---

## Network Security

### Unusual Outbound Traffic

```spl
index=firewall direction=outbound 
| stats sum(bytes) as total_bytes BY src_ip, dest_ip
| where total_bytes > 1000000000
| sort - total_bytes
```

### Port Scan Detection

```spl
index=firewall action=blocked
| bin _time span=1m
| stats dc(dest_port) as ports BY _time, src_ip
| where ports > 20
```

### Connection to New External IP

```spl
index=firewall direction=outbound dest_ip!=10.* dest_ip!=192.168.* dest_ip!=172.16.*
| stats count BY dest_ip earliest(_time) as first_seen
| where first_seen > relative_time(now(), "-24h")
```

### DNS Exfiltration Indicators

```spl
index=dns 
| eval query_len = len(query)
| where query_len > 50
| stats count as long_queries BY src_ip, domain
| where long_queries > 100
```

---

## Endpoint Security

### Process Execution Anomalies

```spl
index=endpoint sourcetype=sysmon EventCode=1
| stats count BY ParentImage, Image
| where count < 5
| sort count
```

### PowerShell Suspicious Activity

```spl
index=endpoint process="*powershell*"
| regex CommandLine="-enc(oded)?|bypass|hidden|downloadstring"
| table _time, host, user, CommandLine
```

### Rare Process Names

```spl
index=endpoint sourcetype=sysmon EventCode=1
| rare limit=20 Image
```

---

## Data Loss Prevention

### Large File Transfers

```spl
index=web 
| where bytes_out > 10000000
| stats sum(bytes_out) as total BY user, dest
| where total > 100000000
```

### After-Hours Data Access

```spl
index=app action=download
| eval hour = tonumber(strftime(_time, "%H"))
| eval weekday = strftime(_time, "%u")
| where (hour < 6 OR hour > 20) OR weekday > 5
| stats count BY user, action
```

### Sensitive Data Access

```spl
index=app (path="*confidential*" OR path="*secret*" OR path="*financial*")
| stats count BY user, path
| sort - count
```

---

## Threat Hunting Templates

### MITRE ATT&CK - Initial Access

```spl
| Phishing payload execution
index=endpoint (Image="*\\wscript.exe" OR Image="*\\cscript.exe")
| where ParentImage="*\\outlook.exe" OR ParentImage="*\\winword.exe"
```

### MITRE ATT&CK - Lateral Movement

```spl
| Remote execution
index=endpoint 
| where Image="*\\psexec.exe" OR Image="*\\wmic.exe" OR match(CommandLine, "/node:")
| stats count BY src_host, dest_host
```

### MITRE ATT&CK - Exfiltration

```spl
index=firewall direction=outbound
| stats sum(bytes) as total BY src_ip, dest_ip
| where total > 500000000
| lookup whitelist_ips dest_ip OUTPUTNEW is_known
| where NOT is_known
```

---

## Alert Correlation

### Related Alerts by IP

```spl
index=alerts 
| stats values(alert_name) as alerts, count as alert_count BY src_ip
| where alert_count > 2
| sort - alert_count
```

### Attack Timeline

```spl
index=alerts src_ip="$target_ip$"
| sort _time
| table _time, alert_name, severity, details
```

---

## Performance Tips for Security Searches

| Tip | Why |
|-----|-----|
| Use indexed fields first | Faster filtering |
| Add time constraints | Reduce data scanned |
| Pre-aggregate in summary index | Speed up recurring searches |
| Use tstats for Data Models | 10-100x faster |

---

## Related Topics

- [correlation-patterns.md](correlation-patterns.md) - Link related events
- [time-series-analysis.md](time-series-analysis.md) - Baseline/anomaly detection
- [../performance/optimization-techniques.md](../performance/optimization-techniques.md) - Fast security searches
