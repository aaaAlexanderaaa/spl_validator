// Role: Curated daily-driver rankings, function topic classification, concise Chinese quick-notes, and safe inline-code/clipboard helpers for the 10.0 Reference Hub.
import type { ReferenceCommandEntry, ReferenceFunctionEntry } from "./generated/referenceData.js";

export type FunctionTopic = "popular" | "all" | "json" | "text" | "cond" | "time" | "mv" | "math" | "stats";

export const POPULAR_COMMANDS = new Set([
  "search", "where", "eval", "stats", "eventstats", "streamstats",
  "rex", "regex", "spath", "lookup", "table", "fields", "rename",
  "dedup", "sort", "head", "tail", "tstats", "timechart", "chart",
  "bin", "fillnull", "mvexpand", "join", "append", "top", "makeresults", "transaction",
]);

export interface FunctionQuickNote {
  zh: string;
  en: string;
  example?: string;
}

export const FUNCTION_QUICK_NOTES: Record<string, FunctionQuickNote> = {
  // Conditional & Null
  if: { zh: "条件三元判断：条件成立返回 X，否则返回 Y", en: "Returns X if predicate is true, else Y", example: 'eval risk = if(status>=500, "high", "low")' },
  case: { zh: "多分支条件匹配，按顺序命中第一个为真的分支", en: "Evaluates condition/value pairs in order", example: 'eval level = case(code>=500, "err", code>=400, "warn", true(), "ok")' },
  coalesce: { zh: "返回参数列表中第一个非空值（常用于字段兜底）", en: "Returns the first non-null argument", example: 'eval src = coalesce(src_ip, client_ip, "unknown")' },
  in: { zh: "判断字段值是否属于给定集合（where / eval 写法）", en: "True if field equals any value in list", example: 'where in(status, 401, 403, 500)' },
  isnull: { zh: "判断字段是否为空或缺失", en: "True when field is null or missing", example: "where isnull(user)" },
  isnotnull: { zh: "判断字段是否非空且存在", en: "True when field is present and non-null", example: "where isnotnull(user)" },
  nullif: { zh: "两值相等时返回 null，否则返回第一个值", en: "Returns null if X equals Y, else X" },
  validate: { zh: "逐项校验条件，返回第一个不成立分支的提示文本", en: "Returns message for first false condition" },
  cidrmatch: { zh: "判断 IP 是否属于指定 CIDR 网段", en: "True if IP falls inside the CIDR subnet", example: 'where cidrmatch("10.0.0.0/8", src_ip)' },
  true: { zh: "恒为真（常作 case() 默认兜底分支）", en: "Always evaluates to true" },
  false: { zh: "恒为假", en: "Always evaluates to false" },
  // Text & Regex
  match: { zh: "判断字符串是否匹配 PCRE 正则表达式", en: "True if string matches PCRE regex", example: `where match('http.host', "^\\d+\\.\\d+\\.\\d+\\.\\d+$")` },
  like: { zh: "SQL 风格通配符匹配（% 任意多字符，_ 单字符）", en: "SQL wildcard match (% and _)", example: 'where like(uri, "/admin/%")' },
  replace: { zh: "用正则替换字符串中的匹配内容", en: "Regex search-and-replace in string", example: 'eval clean = replace(url, "\\?.*$", "")' },
  lower: { zh: "将字符串转为全小写", en: "Converts string to lowercase", example: "eval user = lower(user)" },
  upper: { zh: "将字符串转为全大写", en: "Converts string to uppercase" },
  len: { zh: "返回字符串字符长度", en: "Returns string length", example: "where len(uri) > 200" },
  substr: { zh: "按起始位置（从 1 开始）与长度截取子串", en: "Extracts substring (1-based index)" },
  split: { zh: "按分隔符把字符串拆分为多值字段", en: "Splits string into multivalue field", example: 'eval parts = split(path, "/")' },
  trim: { zh: "去除首尾空白或指定字符", en: "Trims leading/trailing characters" },
  ltrim: { zh: "去除左侧空白或指定字符", en: "Trims leading characters" },
  rtrim: { zh: "去除右侧空白或指定字符", en: "Trims trailing characters" },
  urldecode: { zh: "对 URL 编码字符串解码（如 %20）", en: "Decodes URL-encoded characters", example: "eval raw_url = urldecode(url)" },
  printf: { zh: "按格式化模板拼接字符串", en: "Formats values using printf pattern" },
  // JSON
  json_object: { zh: "按成对键值构造 JSON 对象字符串", en: "Builds a JSON object from key/value pairs", example: `eval body = json_object("host", host, "url", 'http.url')` },
  json_extract: { zh: "按路径从 JSON 字符串提取单个或多个值", en: "Extracts values from JSON by path", example: 'eval user = json_extract(payload, "actor.name")' },
  json_array: { zh: "用传入参数构造 JSON 数组", en: "Builds a JSON array from arguments" },
  json_keys: { zh: "返回 JSON 对象顶层键名列表（多值）", en: "Returns keys of a JSON object" },
  json_set: { zh: "在 JSON 指定路径写入或更新键值", en: "Sets key/value at path inside JSON" },
  json_delete: { zh: "删除 JSON 对象中的指定路径键", en: "Deletes path from JSON object" },
  json_valid: { zh: "判断字符串是否为合法 JSON", en: "True if string is valid JSON" },
  json_append: { zh: "向 JSON 数组路径追加元素", en: "Appends value to a JSON array" },
  json_extend: { zh: "将多个 JSON 数组合并扩展", en: "Extends a JSON array with elements" },
  json_array_to_mv: { zh: "把 JSON 数组转为 Splunk 多值字段", en: "Converts JSON array into multivalue field" },
  // Multivalue
  mvjoin: { zh: "用指定分隔符把多值字段拼接为单个字符串", en: "Joins multivalue items into one string", example: 'eval text = mvjoin(msgs, " || ")' },
  mvindex: { zh: "按 0 起始下标取出多值字段的第 N 项或切片", en: "Returns item(s) at 0-based index", example: "eval first = mvindex(parts, 0)" },
  mvcount: { zh: "统计多值字段的元素个数（空字段返回 null）", en: "Returns number of values in field", example: "where mvcount(ip_list) > 3" },
  mvfilter: { zh: "按布尔条件筛选保留多值字段中的匹配元素", en: "Filters multivalue items by condition", example: 'eval errs = mvfilter(match(codes, "^5"))' },
  mvfind: { zh: "查找多值字段中首个匹配正则的元素下标", en: "Finds 0-based index matching regex" },
  mvappend: { zh: "合并多个单值或多值字段为新多值字段", en: "Combines values into one multivalue field" },
  mvdedup: { zh: "去除多值字段中的重复项", en: "Removes duplicate items from multivalue" },
  mvzip: { zh: "将两个多值字段按位配对拼接", en: "Zips two multivalue fields element-wise" },
  mvsort: { zh: "按字典序排列多值字段元素", en: "Sorts multivalue items lexicographically" },
  // Time
  strftime: { zh: "把 Unix 时间戳格式化为可读时间字符串", en: "Formats epoch timestamp into string", example: 'eval ts = strftime(_time, "%Y-%m-%d %H:%M:%S")' },
  strptime: { zh: "把时间字符串解析为 Unix 时间戳", en: "Parses formatted time string to epoch", example: 'eval epoch = strptime(ts, "%Y-%m-%d %H:%M:%S")' },
  now: { zh: "返回当前搜索执行的 Unix 时间戳（秒）", en: "Returns current epoch time in seconds" },
  relative_time: { zh: "基于基准时间按相对偏移（如 -1h@h）计算时间戳", en: "Computes epoch time with relative modifier", example: 'eval hour = relative_time(_time, "@h")' },
  // Math & Type & Crypto
  tonumber: { zh: "将字符串转换为数值（支持进制参数）", en: "Converts string to number", example: "eval bytes = tonumber(raw_bytes)" },
  tostring: { zh: "将数值/布尔转为字符串（支持 commas/duration/hex）", en: "Converts number/bool to string", example: 'eval dur = tostring(secs, "duration")' },
  round: { zh: "按指定小数位四舍五入", en: "Rounds number to decimal places", example: "eval sec = round(ms / 1000, 2)" },
  floor: { zh: "向下取整", en: "Rounds down to integer" },
  ceil: { zh: "向上取整", en: "Rounds up to integer" },
  abs: { zh: "取绝对值", en: "Returns absolute value" },
  md5: { zh: "计算字符串 MD5 哈希", en: "Computes MD5 hash" },
  sha256: { zh: "计算字符串 SHA-256 哈希", en: "Computes SHA-256 hash" },
  // Stats aggregations
  count: { zh: "统计事件行数或某字段非空次数", en: "Counts events or non-null field values", example: "| stats count BY host" },
  dc: { zh: "去重计数（distinct_count 简写）", en: "Distinct value count", example: "| stats dc(src_ip) AS uniq_ips BY host" },
  values: { zh: "收集字段所有去重后的唯一值列表（按字典序）", en: "Unique sorted values of a field", example: "| stats values(uri) AS uris BY src_ip" },
  list: { zh: "按出现顺序保留字段值列表（不去重，默认最多 100 条）", en: "Ordered values preserving duplicates" },
  sum: { zh: "计算数值字段总和", en: "Sum of numeric field values", example: "| stats sum(bytes) AS total_bytes BY host" },
  avg: { zh: "计算数值字段平均值", en: "Average of numeric values", example: "| stats avg(latency_ms) AS avg_ms BY service" },
  min: { zh: "取最小值", en: "Minimum value" },
  max: { zh: "取最大值", en: "Maximum value" },
  earliest: { zh: "取时间最早（_time 最小）的事件对应字段值", en: "Value from earliest event by _time" },
  latest: { zh: "取时间最新（_time 最大）的事件对应字段值", en: "Value from latest event by _time" },
  median: { zh: "取中位数（等同 perc50）", en: "Median value (50th percentile)" },
  stdev: { zh: "计算样本标准差", en: "Sample standard deviation" },
  range: { zh: "计算最大值与最小值之差", en: "Difference between max and min" },
};

export function classifyFunctionTopic(fn: ReferenceFunctionEntry): Exclude<FunctionTopic, "popular" | "all"> {
  if (fn.scope === "stats") return "stats";
  const n = fn.name.toLowerCase();
  if (n.startsWith("json")) return "json";
  if (n.startsWith("mv")) return "mv";
  if (["now", "time", "strftime", "strptime", "relative_time"].includes(n)) return "time";
  if (["if", "case", "coalesce", "in", "isnull", "isnotnull", "isbool", "isint", "isnum", "isstr", "ismv", "null", "nullif", "true", "false", "validate", "cidrmatch", "searchmatch"].includes(n)) return "cond";
  if (["match", "like", "replace", "lower", "upper", "len", "substr", "split", "trim", "ltrim", "rtrim", "urldecode", "printf", "spath", "md5", "sha1", "sha256", "sha512"].includes(n)) return "text";
  return "math";
}

export function isPopularFunction(fn: ReferenceFunctionEntry): boolean {
  return Boolean(FUNCTION_QUICK_NOTES[fn.name.toLowerCase()]);
}

export function commandTypeLabel(type: ReferenceCommandEntry["type"], isZh: boolean): string {
  if (type === "generating") return isZh ? "生成" : "generating";
  if (type === "transforming") return isZh ? "聚合" : "transforming";
  if (type === "dataset") return isZh ? "数据集" : "dataset";
  if (type === "orchestrating") return isZh ? "编排" : "orchestrating";
  return isZh ? "流式" : "streaming";
}

export function buildCommandInsertSnippet(cmd: ReferenceCommandEntry): string {
  const ex = cmd.example.trim();
  if (ex) {
    const cleaned = ex.replace(/^\.\.\.\s*/, "").trim();
    if (cleaned.startsWith("|")) return cleaned;
    const pipeIdx = cleaned.indexOf("|");
    if (pipeIdx >= 0 && cmd.type !== "generating") return cleaned.slice(pipeIdx).trim();
    return cleaned;
  }
  return cmd.type === "generating" ? `${cmd.name} ` : `| ${cmd.name} `;
}

export function buildFunctionInsertSnippet(fn: ReferenceFunctionEntry): string {
  const note = FUNCTION_QUICK_NOTES[fn.name.toLowerCase()];
  if (note?.example) return note.example.startsWith("|") ? note.example : `| ${note.example}`;
  return fn.scope === "stats" ? `| stats ${fn.name}(field)` : `| eval result = ${fn.name}()`;
}

export function formatInlineBackticks(text: string): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return esc(text).replace(/`([^`]+)`/g, `<code class="ref-inline-code">$1</code>`);
}

export function copyWithFeedback(text: string, btn: HTMLButtonElement, isZh: boolean): void {
  const orig = btn.textContent ?? "";
  const done = () => {
    btn.textContent = isZh ? "已复制 ✓" : "Copied ✓";
    btn.classList.add("is-copied");
    window.setTimeout(() => {
      btn.textContent = orig;
      btn.classList.remove("is-copied");
    }, 1200);
  };
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(done);
  } else {
    done();
  }
}

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function renderCommandDetailHtml(
  cmd: ReferenceCommandEntry | null,
  isZh: boolean,
  activeCommands: ReadonlySet<string>,
  canInsert: boolean,
): string {
  if (!cmd) return `<div class="wb-empty">${isZh ? "从左侧选择一条命令查看语法与示例。" : "Select a command on the left."}</div>`;
  const insertSnip = buildCommandInsertSnippet(cmd);
  const inQuery = activeCommands.has(cmd.name);
  const relatedHtml = cmd.related.length
    ? `<div class="ref-related-row"><span class="wb-label">${isZh ? "相关命令" : "Related"}</span>` +
      cmd.related.map((r) => `<button type="button" class="wb-chip" data-jump-cmd="${escHtml(r)}">${escHtml(r)}</button>`).join("") +
      `</div>`
    : "";

  return (
    `<div class="ref-detail-head">` +
    `<div class="ref-detail-title-row">` +
    `<span class="ref-detail-name">${escHtml(cmd.name)}</span>` +
    `<span class="wb-cat-pill">${escHtml(commandTypeLabel(cmd.type, isZh))}</span>` +
    (inQuery ? `<span class="wb-cat-pill wb-cat-pill--perf">${isZh ? "当前查询已用" : "In query"}</span>` : "") +
    (cmd.filtersEvents ? `<span class="wb-cat-pill" data-sev="warning">${isZh ? "会过滤事件" : "Filters rows"}</span>` : "") +
    (cmd.aliases.length ? `<span class="wb-pos">${isZh ? "别名：" : "Alias: "}${escHtml(cmd.aliases.join(", "))}</span>` : "") +
    `</div>` +
    `<a class="ref-doc-link" href="${escHtml(cmd.docUrl)}" target="_blank" rel="noopener noreferrer">${isZh ? "官方 10.0 文档 ↗" : "10.0 Docs ↗"}</a>` +
    `</div>` +
    (cmd.summaryZh ? `<div class="ref-summary-zh">${escHtml(cmd.summaryZh)}</div>` : "") +
    (cmd.shortdesc ? `<div class="ref-summary-en">${escHtml(cmd.shortdesc)}</div>` : "") +
    `<div class="ref-code-card">` +
    `<div class="ref-code-head">` +
    `<span class="wb-label">${isZh ? "官方语法" : "Syntax"}</span>` +
    `<div class="wb-controls">` +
    `<button type="button" class="wb-btn wb-btn--ghost" data-copy-text="${escHtml(cmd.syntax)}">${isZh ? "复制语法" : "Copy"}</button>` +
    (!cmd.example && canInsert
      ? `<button type="button" class="wb-btn wb-btn--primary" data-insert-snip="${escHtml(insertSnip)}">${isZh ? "插入编辑器" : "Insert"}</button>`
      : "") +
    `</div></div>` +
    `<pre class="ref-code-pre">${escHtml(cmd.syntax)}</pre>` +
    `</div>` +
    (cmd.example
      ? `<div class="ref-code-card">` +
        `<div class="ref-code-head">` +
        `<span class="wb-label">${isZh ? "用法示例" : "Example"}</span>` +
        `<div class="wb-controls">` +
        `<button type="button" class="wb-btn wb-btn--ghost" data-copy-text="${escHtml(cmd.example)}">${isZh ? "复制示例" : "Copy"}</button>` +
        (canInsert
          ? `<button type="button" class="wb-btn wb-btn--primary" data-insert-snip="${escHtml(insertSnip)}">${isZh ? "插入编辑器" : "Insert"}</button>`
          : "") +
        `</div></div>` +
        (cmd.exampleComment ? `<div class="ref-code-note">${escHtml(cmd.exampleComment)}</div>` : "") +
        `<pre class="ref-code-pre">${escHtml(cmd.example)}</pre>` +
        `</div>`
      : "") +
    relatedHtml
  );
}

export function renderFunctionDetailHtml(
  fn: ReferenceFunctionEntry | null,
  isZh: boolean,
  canInsert: boolean,
): string {
  if (!fn) return `<div class="wb-empty">${isZh ? "从左侧选择一个函数查看参数与示例。" : "Select a function on the left."}</div>`;
  const note = FUNCTION_QUICK_NOTES[fn.name.toLowerCase()];
  const insertSnip = buildFunctionInsertSnippet(fn);
  return (
    `<div class="ref-detail-head">` +
    `<div class="ref-detail-title-row">` +
    `<span class="ref-detail-name">${escHtml(fn.name)}</span>` +
    `<span class="wb-cat-pill wb-cat-pill--perf">${fn.scope === "stats" ? "stats / chart" : "eval / where"}</span>` +
    `</div>` +
    `<a class="ref-doc-link" href="${escHtml(fn.docUrl)}" target="_blank" rel="noopener noreferrer">${isZh ? "官方函数文档 ↗" : "10.0 Docs ↗"}</a>` +
    `</div>` +
    (note ? `<div class="ref-summary-zh">${escHtml(isZh ? note.zh : note.en)}</div>` : "") +
    (fn.description ? `<div class="ref-summary-en">${escHtml(fn.description)}</div>` : "") +
    `<div class="ref-code-card">` +
    `<div class="ref-code-head">` +
    `<span class="wb-label">${isZh ? "函数签名" : "Signature"}</span>` +
    `<div class="wb-controls">` +
    `<button type="button" class="wb-btn wb-btn--ghost" data-copy-text="${escHtml(fn.syntax)}">${isZh ? "复制签名" : "Copy"}</button>` +
    (!note?.example && canInsert
      ? `<button type="button" class="wb-btn wb-btn--primary" data-insert-snip="${escHtml(insertSnip)}">${isZh ? "插入编辑器" : "Insert"}</button>`
      : "") +
    `</div></div>` +
    `<pre class="ref-code-pre">${escHtml(fn.syntax)}</pre>` +
    `</div>` +
    (note?.example
      ? `<div class="ref-code-card">` +
        `<div class="ref-code-head">` +
        `<span class="wb-label">${isZh ? "常用写法" : "Usage"}</span>` +
        `<div class="wb-controls">` +
        `<button type="button" class="wb-btn wb-btn--ghost" data-copy-text="${escHtml(note.example)}">${isZh ? "复制" : "Copy"}</button>` +
        (canInsert
          ? `<button type="button" class="wb-btn wb-btn--primary" data-insert-snip="${escHtml(insertSnip)}">${isZh ? "插入编辑器" : "Insert"}</button>`
          : "") +
        `</div></div>` +
        `<pre class="ref-code-pre">${escHtml(note.example)}</pre>` +
        `</div>`
      : "")
  );
}
