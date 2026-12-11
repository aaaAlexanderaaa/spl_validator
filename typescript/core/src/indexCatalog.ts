// Role: Per-index/sourcetype field catalog, Splunk Search Bar discovery queries, and TSV/CSV/JSONL paste importers.
import { macroLookupKey, parseMacrosConf } from "./context.js";
import type { MacroDefinition } from "./context.js";
import { formatSplunkConf } from "./confLayer.js";
import type { ConfStanzas } from "./confLayer.js";

export type FieldProvenance = "observed" | "declared" | "manual";

export interface IndexFieldEntry {
  name: string;
  count?: number;
  provenance: FieldProvenance;
  description?: string;
}

export interface IndexSchemaRecord {
  id: string;
  index: string;
  sourcetype: string;
  sampleWindow?: string;
  updatedAt: string;
  fields: IndexFieldEntry[];
}

export interface DiscoveryQueryTemplate {
  id: string;
  titleZh: string;
  titleEn: string;
  purposeZh: string;
  purposeEn: string;
  target: "inventory" | "fields" | "macros" | "limits";
  spl: string;
}

export function buildDiscoveryQueries(indexName = "main", sourcetype = "*"): DiscoveryQueryTemplate[] {
  const idx = indexName.trim() || "main";
  const st = sourcetype.trim() || "*";
  return [
    {
      id: "inventory",
      titleZh: "1. 列出活跃 Index 与 Sourcetype（最快，读 TSIDX）",
      titleEn: "1. List active indexes & sourcetypes (fast TSIDX)",
      purposeZh: "先确认环境中有哪些活跃索引和日志类型，不扫描原始事件。",
      purposeEn: "Discover active index/sourcetype pairs without scanning raw events.",
      target: "inventory",
      spl: `| tstats count WHERE index=* earliest=-7d latest=now BY index sourcetype\n| sort - count\n| table index sourcetype count`,
    },
    {
      id: "fieldsummary",
      titleZh: "2. 采集指定 Index/Sourcetype 的实际字段（含搜索时提取/JSON/Lookup）",
      titleEn: "2. Sample fields for an index/sourcetype (includes search-time & KV/JSON)",
      purposeZh: "在 Splunk Search Bar 运行后，直接复制表格或导出 CSV/JSON 粘贴回此处。",
      purposeEn: "Run in Splunk Search Bar and paste the resulting table, CSV, or JSON here.",
      target: "fields",
      spl: `index="${idx}" sourcetype="${st}" earliest=-24h latest=now\n| head 2000\n| fieldsummary maxvals=1\n| eval index="${idx}", sourcetype="${st}"\n| table index sourcetype field count is_exact`,
    },
    {
      id: "walklex",
      titleZh: "3. 补充索引时字段词典（walklex，零原始事件扫描）",
      titleEn: "3. List indexed-time fields via walklex (zero raw scan)",
      purposeZh: "适合超大索引快速拿到索引时字段（注意不含搜索时 EXTRACT/JSON 字段）。",
      purposeEn: "Fast indexed-time field lexicon scan (excludes search-time extractions).",
      target: "fields",
      spl: `| walklex index="${idx}" type=field\n| dedup term\n| rename term AS field\n| eval index="${idx}", sourcetype="*"\n| table index sourcetype field`,
    },
    {
      id: "macros_rest",
      titleZh: "4. 导出当前账号可见的全部宏定义（JSON Lines，防引号/正则错位）",
      titleEn: "4. Export accessible macros (JSON Lines via tojson)",
      purposeZh: "运行后直接复制单列 json 结果粘贴，自动转成标准 macros.conf。",
      purposeEn: "Copy the single json column and paste here to import into macros.conf.",
      target: "macros",
      spl: `| rest /servicesNS/-/-/configs/conf-macros splunk_server=local count=0 timeout=30 strict=true\n| table title args definition iseval validation errormsg description eai:acl.app\n| tojson output_field=json\n| table json`,
    },
    {
      id: "limits_rest",
      titleZh: "5. 导出当前 Search Head 生效的 limits.conf",
      titleEn: "5. Export effective Search Head limits.conf",
      purposeZh: "把当前集群生效的限额参数直接粘贴导入到 local/limits.conf 覆盖层。",
      purposeEn: "Paste output to populate local/limits.conf overrides.",
      target: "limits",
      spl: `| rest /services/configs/conf-limits splunk_server=local count=0 timeout=30 strict=true\n| tojson output_field=json\n| table json`,
    },
  ];
}

function parseDelimitedRow(line: string, delim: string): string[] {
  if (delim === "\t") return line.split("\t").map((s) => s.trim());
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') inQ = false;
      else cur += ch;
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === delim) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseTabularObjects(raw: string): Record<string, string>[] {
  const trimmed = raw.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return [];

  // 1. JSON array
  if (trimmed.startsWith("[")) {
    try {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr)) {
        return arr.filter((x) => x && typeof x === "object") as Record<string, string>[];
      }
    } catch {
      // fall through
    }
  }

  // 2. JSON Lines (including Splunk `| tojson output_field=json | table json` where first line may be literal `json`)
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const jsonLines: Record<string, string>[] = [];
  for (const line of lines) {
    if (line === "json" || line === '"json"') continue;
    let candidate = line;
    if (candidate.startsWith('"{') && candidate.endsWith('}"')) {
      try {
        candidate = JSON.parse(candidate) as string;
      } catch {
        // ignore
      }
    }
    if (candidate.startsWith("{") && candidate.endsWith("}")) {
      try {
        const obj = JSON.parse(candidate) as Record<string, unknown>;
        const norm: Record<string, string> = {};
        for (const [k, v] of Object.entries(obj)) {
          norm[k] = v === null || v === undefined ? "" : String(v);
        }
        jsonLines.push(norm);
      } catch {
        // ignore malformed line
      }
    }
  }
  if (jsonLines.length) return jsonLines;

  // 3. TSV or CSV table (Splunk Web copy-paste uses tabs; export uses commas)
  const delim = lines[0]!.includes("\t") ? "\t" : ",";
  const headers = parseDelimitedRow(lines[0]!, delim).map((h) => h.toLowerCase());
  const rows: Record<string, string>[] = [];
  if (headers.length === 1 && !["field", "name", "term", "index", "sourcetype"].includes(headers[0]!)) {
    // Plain newline-separated list of field names!
    for (const l of lines) rows.push({ field: l });
    return rows;
  }
  for (let i = 1; i < lines.length; i++) {
    const cols = parseDelimitedRow(lines[i]!, delim);
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]!] = cols[c] ?? "";
    }
    rows.push(obj);
  }
  return rows;
}

/**
 * Import pasted Splunk Search Bar output (`fieldsummary`, `walklex`, `tstats`, CSV, TSV, JSONL, or plain list)
 * into structured Index × Sourcetype schema records.
 */
export function parseIndexFieldsPaste(
  raw: string,
  fallbackIndex = "default",
  fallbackSourcetype = "*",
): IndexSchemaRecord[] {
  const rows = parseTabularObjects(raw);
  const grouped = new Map<string, { index: string; sourcetype: string; fields: Map<string, IndexFieldEntry> }>();

  for (const row of rows) {
    const idx = (row["index"] || fallbackIndex || "default").trim();
    const st = (row["sourcetype"] || fallbackSourcetype || "*").trim();
    const fieldName = (row["field"] || row["term"] || row["name"] || "").trim();
    const key = `${idx}::${st}`;

    if (!grouped.has(key)) {
      grouped.set(key, { index: idx, sourcetype: st, fields: new Map() });
    }
    if (fieldName) {
      const cnt = row["count"] ? Number(row["count"]) : undefined;
      grouped.get(key)!.fields.set(fieldName, {
        name: fieldName,
        ...(cnt !== undefined && !Number.isNaN(cnt) ? { count: cnt } : {}),
        provenance: "observed",
      });
    }
  }

  const now = new Date().toISOString();
  return [...grouped.entries()].map(([id, entry]) => ({
    id,
    index: entry.index,
    sourcetype: entry.sourcetype,
    updatedAt: now,
    fields: [...entry.fields.values()].sort((a, b) => a.name.localeCompare(b.name)),
  }));
}

/**
 * Import pasted Splunk `| rest .../conf-macros | tojson` OR raw `macros.conf` text into both
 * structured MacroDefinitions and clean official `macros.conf` INI text.
 */
export function parseMacrosImport(raw: string): {
  macros: Record<string, MacroDefinition>;
  confText: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { macros: {}, confText: "" };

  // Check if it looks like INI macros.conf first
  if (/^\[[^\]]+\]/m.test(trimmed) && /^\s*definition\s*=/im.test(trimmed)) {
    return { macros: parseMacrosConf(trimmed, "imported:macros.conf"), confText: trimmed };
  }

  const rows = parseTabularObjects(trimmed);
  const stanzas: ConfStanzas = {};
  const macros: Record<string, MacroDefinition> = {};

  for (const row of rows) {
    const title = (row["title"] || row["name"] || "").trim();
    const definition = row["definition"];
    if (!title || definition === undefined) continue;
    const kv: Record<string, string> = { definition };
    if (row["args"]) kv["args"] = row["args"];
    if (row["iseval"] && /^(true|1|t)$/i.test(row["iseval"])) kv["iseval"] = "1";
    if (row["validation"]) kv["validation"] = row["validation"];
    if (row["errormsg"]) kv["errormsg"] = row["errormsg"];
    stanzas[title] = kv;

    const arityM = /^(.+?)\((\d+)\)$/.exec(title);
    const baseName = arityM ? arityM[1]!.trim() : title;
    const args = (row["args"] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const arity = arityM ? parseInt(arityM[2]!, 10) : args.length;
    macros[macroLookupKey(baseName, arity)] = {
      name: baseName,
      args,
      definition,
      ...(kv["iseval"] ? { iseval: true } : {}),
      ...(kv["validation"] ? { validation: kv["validation"] } : {}),
      ...(kv["errormsg"] ? { errormsg: kv["errormsg"] } : {}),
      source: row["eai:acl.app"] ? `rest:${row["eai:acl.app"]}` : "rest:macros",
    };
  }

  return { macros, confText: formatSplunkConf(stanzas) };
}

/**
 * Import pasted `| rest /services/configs/conf-limits | tojson` OR raw `limits.conf` into clean `limits.conf` INI text.
 */
export function parseLimitsImport(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^\[[^\]]+\]/m.test(trimmed) && /=/.test(trimmed)) return trimmed;

  const rows = parseTabularObjects(trimmed);
  const stanzas: ConfStanzas = {};
  const IGNORE_KEYS = new Set(["title", "author", "id", "updated", "published", "splunk_server"]);
  for (const row of rows) {
    const title = (row["title"] || "").trim();
    if (!title) continue;
    const kv: Record<string, string> = {};
    for (const [k, v] of Object.entries(row)) {
      if (IGNORE_KEYS.has(k) || k.startsWith("eai:") || v === "") continue;
      if (/^-?\d+(\.\d+)?$/.test(v)) kv[k] = v;
    }
    if (Object.keys(kv).length) stanzas[title] = kv;
  }
  return formatSplunkConf(stanzas);
}

/**
 * Resolve all known fields from an index catalog that match the query's `index=` / `sourcetype=` clauses.
 */
export function resolveCatalogFieldsForQuery(
  spl: string,
  catalog: readonly IndexSchemaRecord[],
): { fields: Set<string>; matchedRecords: IndexSchemaRecord[] } {
  if (!catalog.length) return { fields: new Set(), matchedRecords: [] };
  const idxMatches = [...spl.matchAll(/\bindex\s*=\s*"?([A-Za-z0-9_*.-]+)"?/gi)].map((m) => m[1]!.toLowerCase());
  const stMatches = [...spl.matchAll(/\bsourcetype\s*=\s*"?([A-Za-z0-9_:*./-]+)"?/gi)].map((m) => m[1]!.toLowerCase());

  const matched = catalog.filter((rec) => {
    const recIdx = rec.index.toLowerCase();
    const recSt = rec.sourcetype.toLowerCase();
    const idxOk =
      !idxMatches.length ||
      recIdx === "*" ||
      recIdx === "default" ||
      idxMatches.some((i) => i === "*" || i === recIdx || (i.endsWith("*") && recIdx.startsWith(i.slice(0, -1))));
    const stOk =
      !stMatches.length ||
      recSt === "*" ||
      stMatches.some((s) => s === "*" || s === recSt || (s.endsWith("*") && recSt.startsWith(s.slice(0, -1))));
    return idxOk && stOk;
  });

  const fields = new Set<string>();
  const targetList = matched.length ? matched : catalog;
  for (const rec of targetList) {
    for (const f of rec.fields) fields.add(f.name);
  }
  return { fields, matchedRecords: matched };
}
