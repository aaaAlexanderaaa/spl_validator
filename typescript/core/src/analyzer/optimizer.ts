// Role: Performance, efficiency, and reliability optimization advisor focused on real Splunk execution bottlenecks.
import type { Pipeline } from "../ast.js";
import type { Position } from "../tokens.js";
import { OFFICIAL_LIMITS } from "./limitsSemantic.js";

export type OptimizationCategory = "performance" | "efficiency" | "reliability";
export type OptimizationImpact = "high" | "medium" | "low";

export interface OptimizationAdvice {
  id: string;
  category: OptimizationCategory;
  impact: OptimizationImpact;
  titleZh: string;
  titleEn: string;
  problemZh: string;
  problemEn: string;
  suggestionZh: string;
  suggestionEn: string;
  stageIndex: number;
  start: Position;
  end: Position;
}

const NON_INDEX_GENERATORS = new Set([
  "makeresults",
  "inputlookup",
  "inputcsv",
  "rest",
  "metadata",
  "metasearch",
  "gentimes",
  "from",
  "mstats",
  "mcatalog",
  "mpreview",
  "datamodel",
  "pivot",
  "loadjob",
  "savedsearch",
  "dbxquery",
  "tstats",
  "walklex",
  "union",
]);

const INDEXED_META_FIELDS = new Set(["index", "sourcetype", "source", "host", "earliest", "latest", "_time"]);

export function analyzeOptimizations(
  pipeline: Pipeline,
  workingSpl: string,
  effectiveLimits?: Record<string, number>,
): OptimizationAdvice[] {
  const advices: OptimizationAdvice[] = [];
  const cmds = pipeline.commands;
  if (!cmds.length) return advices;

  const first = cmds[0]!;
  const firstName = first.name.toLowerCase();
  const firstSlice = workingSpl.slice(first.start.offset, Math.max(first.start.offset, first.end.offset));

  // 1. Base search missing index= / sourcetype=
  if (firstName === "search" || !NON_INDEX_GENERATORS.has(firstName)) {
    const hasIndex = /\bindex\s*=/i.test(firstSlice);
    const hasSourcetype = /\bsourcetype\s*=/i.test(firstSlice);
    if (!hasIndex && firstName === "search") {
      advices.push({
        id: "OPT_MISSING_INDEX",
        category: "performance",
        impact: "high",
        titleZh: "起始搜索未限定 index",
        titleEn: "Base search does not specify an index",
        problemZh: "未指定 index= 时，Splunk 会扫描当前角色默认可见的全部索引，大幅增加磁盘 I/O 与检索耗时。",
        problemEn: "Omitting index= scans all default indexes visible to the user role, increasing I/O and latency.",
        suggestionZh: "在起始搜索显式指定具体的 index=<索引名>（避免 index=*）。",
        suggestionEn: "Explicitly scope the base search with index=<name> (avoid index=*).",
        stageIndex: 0,
        start: first.start,
        end: first.end,
      });
    } else if (hasIndex && /\bindex\s*=\s*\*(?!\w)/i.test(firstSlice)) {
      advices.push({
        id: "OPT_WILDCARD_INDEX",
        category: "performance",
        impact: "high",
        titleZh: "避免使用 index=* 全量扫描",
        titleEn: "Avoid wildcard index=*",
        problemZh: "index=* 会遍历全部授权索引桶，导致搜索任务抢占大量 Indexer 资源。",
        problemEn: "index=* scans every authorized index bucket and heavily loads indexers.",
        suggestionZh: "改为具体的索引列表，例如 index=security OR index=endpoint。",
        suggestionEn: "Replace index=* with explicit index names such as index=security.",
        stageIndex: 0,
        start: first.start,
        end: first.end,
      });
    }
    if (hasIndex && !hasSourcetype && firstName === "search") {
      advices.push({
        id: "OPT_MISSING_SOURCETYPE",
        category: "efficiency",
        impact: "medium",
        titleZh: "建议在起始搜索限定 sourcetype",
        titleEn: "Consider scoping sourcetype in base search",
        problemZh: "同一索引往往混存多种日志类型，不限定 sourcetype 会拉取无关事件并触发多余的字段提取。",
        problemEn: "An index often contains multiple log types; omitting sourcetype pulls irrelevant events and extractions.",
        suggestionZh: "如果目标数据来自固定日志源，请在首段补上 sourcetype=<类型>。",
        suggestionEn: "Add sourcetype=<type> to the base search when targeting a specific log source.",
        stageIndex: 0,
        start: first.start,
        end: first.end,
      });
    }
  }

  // 2. Leading wildcard in base search or mid-pipeline search
  for (let i = 0; i < cmds.length; i++) {
    const cmd = cmds[i]!;
    const cname = cmd.name.toLowerCase();
    const slice = workingSpl.slice(cmd.start.offset, Math.max(cmd.start.offset, cmd.end.offset));

    if (cname === "search") {
      const leadWild = /(?:=|\s)"?\*[A-Za-z0-9_.-]{2,}/g.exec(slice);
      if (leadWild) {
        advices.push({
          id: "OPT_LEADING_WILDCARD",
          category: "performance",
          impact: "high",
          titleZh: "前置通配符会跳过索引前缀加速",
          titleEn: "Leading wildcard bypasses TSIDX prefix lookup",
          problemZh: `条件中出现前置通配符（如 ${leadWild[0].trim()}），Splunk 无法直接利用词典前缀定位，只能退化为扫描更多原始事件。`,
          problemEn: `Leading wildcard (${leadWild[0].trim()}) cannot use TSIDX prefix lookup and forces broader raw scanning.`,
          suggestionZh: "尽量改为后缀通配（prefix*）、精确分词匹配，或先用已知字段缩小集合后再做子串/正则过滤。",
          suggestionEn: "Prefer trailing wildcards (prefix*), exact tokens, or narrow by indexed fields first.",
          stageIndex: i,
          start: cmd.start,
          end: cmd.end,
        });
      }
    }

    // 3. join vs stats/lookup
    if (cname === "join") {
      const cap = effectiveLimits?.["join.subsearch_maxout"] ?? OFFICIAL_LIMITS["join.subsearch_maxout"] ?? 50000;
      advices.push({
        id: "OPT_JOIN_ALTERNATIVE",
        category: "performance",
        impact: "high",
        titleZh: "join 存在子搜索截断与内存开销",
        titleEn: "join has subsearch truncation and high memory cost",
        problemZh: `join 会在 Search Head 侧把子搜索结果加载进内存，且默认最多返回 ${cap.toLocaleString("en-US")} 行，超出部分会被静默丢弃。`,
        problemEn: `join materializes subsearch rows on the Search Head and truncates above ${cap.toLocaleString("en-US")} rows.`,
        suggestionZh: "静态维表优先改为 lookup；多源关联优先用 (index=a OR index=b) | stats values(*) by <关联键> 替代。",
        suggestionEn: "Prefer lookup for reference tables or (index=a OR index=b) | stats values(*) by <key> for correlation.",
        stageIndex: i,
        start: cmd.start,
        end: cmd.end,
      });
    }

    // 4. transaction cost & bounding
    if (cname === "transaction") {
      const hasBound = "maxspan" in cmd.options || "maxpause" in cmd.options || "maxevents" in cmd.options;
      advices.push({
        id: "OPT_TRANSACTION_COST",
        category: "performance",
        impact: hasBound ? "medium" : "high",
        titleZh: hasBound ? "transaction 状态开销较高" : "transaction 未设时间/事件上限",
        titleEn: hasBound ? "transaction has high stateful memory cost" : "Unbounded transaction command",
        problemZh: hasBound
          ? "transaction 必须在 Search Head 上按时间顺序缓存所有打开的事务，并发高时容易触及内存和 maxopentxn 上限。"
          : "未设置 maxspan/maxpause/maxevents 时，transaction 容易堆积大量未闭合事务并触发默认 1,000 事件截断。",
        problemEn: hasBound
          ? "transaction buffers all open transactions in memory on the Search Head and does not distribute across indexers."
          : "Without maxspan/maxpause/maxevents, transaction buffers unbounded state and truncates at 1,000 events.",
        suggestionZh: "若只需按会话 ID 聚合首尾时间或事件列表，优先改用 stats min(_time) max(_time) values(...) by session_id；确需 transaction 时加上 maxspan 与 maxpause。",
        suggestionEn: "Use stats by session_id when simple grouping suffices; otherwise bound transaction with maxspan and maxpause.",
        stageIndex: i,
        start: cmd.start,
        end: cmd.end,
      });
    }

    // 5. sort 0
    if (cname === "sort" && (String(cmd.options["limit"] ?? "") === "0" || String(cmd.args[0]?.value ?? "") === "0")) {
      advices.push({
        id: "OPT_SORT_UNLIMITED",
        category: "efficiency",
        impact: "medium",
        titleZh: "sort 0 会把全量结果拉回 Search Head 排序",
        titleEn: "sort 0 pulls all rows to the Search Head",
        problemZh: "使用 sort 0 取消行数限制会显著放大网络传输与排序内存开销。",
        problemEn: "Removing sort's row limit forces full-result sorting on the Search Head.",
        suggestionZh: "仅在导出全量报表或紧接 streamstats 依赖全序时使用 sort 0；展示 Top N 建议直接写 sort 100 或改用 top。",
        suggestionEn: "Use an explicit cap like sort 100 unless full ordering is required by downstream streamstats.",
        stageIndex: i,
        start: cmd.start,
        end: cmd.end,
      });
    }

    // 6. table * / fields *
    if ((cname === "table" || cname === "fields") && cmd.args.some((a) => String(a.value) === "*")) {
      advices.push({
        id: "OPT_TABLE_WILDCARD",
        category: "efficiency",
        impact: "medium",
        titleZh: `${cname} * 会阻止字段裁剪优化`,
        titleEn: `${cname} * disables Splunk field projection optimization`,
        problemZh: `使用 ${cname} * 会迫使 Splunk 对每条事件提取并传输所有字段，包括从未展示或使用的字段。`,
        problemEn: `Using ${cname} * forces Splunk to extract and transmit every field, defeating projection elimination.`,
        suggestionZh: `明确列出实际需要的字段名，例如 | ${cname} _time host user action。`,
        suggestionEn: `Explicitly list only the required fields, e.g., | ${cname} _time host user action.`,
        stageIndex: i,
        start: cmd.start,
        end: cmd.end,
      });
    }

    // 7. mvexpand / rex before a later filter stage
    if (cname === "mvexpand" || cname === "rex") {
      const laterFilter = cmds.slice(i + 1).find((c) => c.name.toLowerCase() === "where" || c.name.toLowerCase() === "search");
      if (laterFilter) {
        advices.push({
          id: cname === "mvexpand" ? "OPT_EARLY_MVEXPAND" : "OPT_EARLY_REX",
          category: "performance",
          impact: cname === "mvexpand" ? "high" : "medium",
          titleZh:
            cname === "mvexpand"
              ? "mvexpand 位于过滤条件之前，可能先放大行数再丢弃"
              : "rex 正则提取位于过滤条件之前",
          titleEn:
            cname === "mvexpand"
              ? "mvexpand runs before a downstream filter"
              : "rex extraction runs before a downstream filter",
          problemZh:
            cname === "mvexpand"
              ? "mvexpand 会把多值字段拆成多倍事件行并消耗大量内存；如果后面的过滤不依赖展开结果，应先过滤再展开。"
              : "对海量原始事件先执行正则提取再过滤，会浪费 CPU 在最终被丢弃的事件上。",
          problemEn:
            cname === "mvexpand"
              ? "mvexpand multiplies event cardinality in memory; filter rows first whenever downstream conditions do not require the expanded field."
              : "Running regex extraction across unfiltered events wastes CPU on rows that will later be dropped.",
          suggestionZh: "将不依赖该阶段输出字段的 search / where 过滤条件尽量提前到此阶段之前。",
          suggestionEn: "Move independent search/where predicates ahead of this stage whenever possible.",
          stageIndex: i,
          start: cmd.start,
          end: cmd.end,
        });
      }
    }

    // 8. append / appendcols subsearch cap
    if (cname === "append" || cname === "appendcols") {
      const cap = effectiveLimits?.["append.maxout"] ?? effectiveLimits?.["subsearch.maxout"] ?? 50000;
      advices.push({
        id: "OPT_SUBSEARCH_TRUNCATION",
        category: "reliability",
        impact: "medium",
        titleZh: `${cname} 子搜索存在行数与超时上限`,
        titleEn: `${cname} subsearch is bounded by maxout and maxtime`,
        problemZh: `${cname} 子搜索受 limits.conf 限制（当前阈值 ${cap.toLocaleString("en-US")} 行），数据量大时结果会被静默截断。`,
        problemEn: `${cname} subsearch is capped by limits.conf (effective ${cap.toLocaleString("en-US")} rows) and may silently truncate.`,
        suggestionZh: "如果两路数据都是事件检索，建议合并为单一搜索 (条件A) OR (条件B) 再用 stats 汇总。",
        suggestionEn: "When combining event searches, merge into (A) OR (B) followed by stats instead of append.",
        stageIndex: i,
        start: cmd.start,
        end: cmd.end,
      });
    }
  }

  // 9. tstats acceleration hint when simple indexed-field search goes directly into stats
  if (firstName === "search" && cmds.length >= 2 && cmds[1]!.name.toLowerCase() === "stats") {
    const fieldAssigns = [...firstSlice.matchAll(/\b([A-Za-z_][A-Za-z0-9_.]*)\s*=/g)].map((m) => m[1]!.toLowerCase());
    const statsSlice = workingSpl.slice(cmds[1]!.start.offset, Math.max(cmds[1]!.start.offset, cmds[1]!.end.offset));
    const onlyIndexed = fieldAssigns.length > 0 && fieldAssigns.every((f) => INDEXED_META_FIELDS.has(f));
    if (onlyIndexed && /\bcount\b/i.test(statsSlice) && !/\b(?:values|list|avg|sum|median)\s*\(/i.test(statsSlice)) {
      advices.push({
        id: "OPT_TSTATS_OPPORTUNITY",
        category: "performance",
        impact: "medium",
        titleZh: "可改用 tstats 直接读取 TSIDX 提速",
        titleEn: "Eligible for tstats TSIDX acceleration",
        problemZh: "首段仅按索引元数据字段过滤并紧接计数 stats，普通 search 仍会解压并读取原始事件。",
        problemEn: "The base search filters only indexed metadata fields before counting; standard search still reads raw events.",
        suggestionZh: "可改写为 | tstats count WHERE index=... sourcetype=... BY host，通常能提速数十倍。",
        suggestionEn: "Rewrite with | tstats count WHERE index=... sourcetype=... BY host for much faster TSIDX-only execution.",
        stageIndex: 0,
        start: first.start,
        end: cmds[1]!.end,
      });
    }
  }

  // 10. 3+ adjacent eval commands
  let evalRunStart = -1;
  let evalRunLen = 0;
  for (let i = 0; i <= cmds.length; i++) {
    const isEval = i < cmds.length && cmds[i]!.name.toLowerCase() === "eval";
    if (isEval) {
      if (evalRunStart === -1) evalRunStart = i;
      evalRunLen += 1;
    } else {
      if (evalRunLen >= 3) {
        const sCmd = cmds[evalRunStart]!;
        const eCmd = cmds[i - 1]!;
        advices.push({
          id: "OPT_MERGE_EVAL_CHAIN",
          category: "efficiency",
          impact: "low",
          titleZh: `连续 ${evalRunLen} 段 eval 可合并书写`,
          titleEn: `${evalRunLen} consecutive eval stages can be merged`,
          problemZh: "多段相邻 eval 拆分成多个管道命令会拉长阅读链路并增加管道调度开销。",
          problemEn: "Chaining multiple adjacent eval commands adds pipeline overhead and verbosity.",
          suggestionZh: "可在单条 eval 中使用逗号分隔多个赋值（如 | eval a=..., b=...），或使用顶部一键修复合并。",
          suggestionEn: "Combine assignments in a single eval separated by commas, or apply AutoFix.",
          stageIndex: evalRunStart,
          start: sCmd.start,
          end: eCmd.end,
        });
      }
      evalRunStart = -1;
      evalRunLen = 0;
    }
  }

  return advices;
}
