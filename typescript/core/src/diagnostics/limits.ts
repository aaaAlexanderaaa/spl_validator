// Role: Bilingual limit explanations; resolved values are distinct from stage and request counts.
import type { DiagnosticParams } from "../models/result.js";
import type { Copy } from "./advice.js";
import type { ResolvedLimit } from "../analyzer/limitsSemantic.js";

/** The rule, optimizer and templates share one set of units and provenance. */
export function limitEvidence(command: string, cap: ResolvedLimit, requested?: number): DiagnosticParams {
  const { key, value, unit, source, baseline, conflict, consequence, constraints } = cap;
  return {
    command, key, value, limit: value, unit, source, baseline, conflict, requested, consequence,
    ...(key === "join_subsearch" || key === "subsearch" ? {
      subsearchMaxout: constraints?.[key === "join_subsearch" ? "join.subsearch_maxout" : "subsearch.maxout"],
      maxResultRows: constraints?.["searchresults.maxresultrows"],
    } : {}),
    ...(key === "transaction" ? {
      maxOpenTxn: constraints?.["transactions.maxopentxn"],
      maxOpenEvents: constraints?.["transactions.maxopenevents"],
    } : {}),
  };
}

function units(unit: string | undefined, zh: boolean): string {
  if (!zh) return unit ?? "";
  switch (unit) {
    case "rows": case "results": return "行";
    case "events": return "条事件";
    case "levels": return "层";
    case "fields": return "个字段";
    case "bytes": return "字节";
    case "MB": return "MB";
    default: return "";
  }
}

export function limitCopy(reason: string, p: DiagnosticParams, zh: boolean): Copy {
  const value = p.limit ?? (typeof p.value === "number" ? p.value : undefined);
  const cmd = p.command ?? (reason === "limit.head" || reason === "limit.tail" ? reason.slice(6)
    : zh ? "该命令" : "This command");
  const cap = value !== undefined && (value > 0 || (value === 0 && reason === "limit.subsearch_depth"))
    ? `${value.toLocaleString("en-US")} ${units(p.unit, zh)}`.trim()
    : "";
  const requested = p.requested ?? p.count;
  const request = requested == null ? "" : `${requested.toLocaleString("en-US")} ${units(p.unit, zh)}`.trim();
  switch (reason) {
    case "limit.join_subsearch":
      return zh
        ? ["join 右侧结果受限", `右侧子搜索${cap ? `当前上限为 ${cap}，超出后` : ""}可能被截断。max 只控制每条主行的匹配数量。`, "保留匹配键及必要列。若语义相同，可评估 lookup 或 stats。"]
        : ["join right-side capacity", `The right subsearch may truncate${cap ? ` above ${cap}` : ""}. max only limits matches per left row.`, "Retain required keys and columns. Consider lookup or stats only if equivalent."];
    case "limit.append":
      return zh
        ? [`${cmd} 子搜索有返回上限`, `子搜索${cap ? `的 maxout 为 ${cap}，超出后` : ""}可能被截断。`, cmd === "appendcols" ? "按行位置拼接前，核对两侧行数和顺序。" : "核对追加的行数是否符合预期。"]
        : [`${cmd} subsearch capacity`, `The subsearch may truncate${cap ? ` at its maxout of ${cap}` : ""}.`, cmd === "appendcols" ? "Check row counts and ordering before aligning columns by position." : "Check the expected number of appended rows."];
    case "limit.mvexpand":
      return zh
        ? ["mvexpand 可能放大行数和内存占用", `多值展开会增加单批内存开销。${cap ? `当前批次内存上限为 ${cap}，超出后该批次可能被截断。` : ""}`, "检查每行的值数量和实际需要的列。"]
        : ["mvexpand can multiply row count and memory", `Expanding values increases memory use per batch.${cap ? ` Batches above ${cap} may be truncated.` : ""}`, "Review the number of values per row and the required columns."];
    case "limit.stats_memory": {
      const stop = p.consequence === "stopAdding" || cmd === "eventstats";
      return zh
        ? [`${cmd} 的内存预算`, `${cap ? `当前内存估算阈值为 ${cap}。` : ""}${stop ? "超过预算时可能停止向事件补充统计字段。" : "超过预算时可能改用磁盘，不是固定的返回行数上限。"}`, "检查分组数量和每个分组需要保存的数据量。"]
        : [`${cmd} memory budget`, `${cap ? `The estimated threshold is ${cap}. ` : ""}${stop ? "The command may stop adding fields to events." : "Processing may spill to disk; this is not a row cap."}`, "Check group cardinality and state size."];
    }
    case "limit.head": case "limit.tail": {
      const first = reason === "limit.head";
      return zh
        ? [`${cmd} 只保留部分事件`, cap ? `当前默认只保留${first ? "前" : "最后"} ${cap}。` : "默认只保留部分输入事件。", "核对需要的条数和输入顺序。"]
        : [`${cmd} limits the result set`, cap ? `Only the ${first ? "first" : "last"} ${cap} are kept by default.` : "Only part of the input is kept by default.", "Check the desired count and ordering."];
    }
    case "limit.sort":
      return zh
        ? ["sort 未指定返回行数", `${cap ? `本次排序默认最多返回 ${cap}。` : "返回条数受默认上限约束。"}`, "按需要明确指定条数；只有确需全量排序时才考虑 sort 0。"]
        : ["sort uses its default count", cap ? `This sort returns up to ${cap}.` : "The default return limit applies.", "Specify a count, or use sort 0 only if all rows are required."];
    case "limit.transaction": {
      const groups = p.maxOpenTxn?.toLocaleString("en-US");
      const events = p.maxOpenEvents?.toLocaleString("en-US");
      const open = groups && events ? (zh
        ? ` 未闭合事务的设置为 maxopentxn=${groups}、maxopenevents=${events}。`
        : ` Open-state settings: maxopentxn=${groups}, maxopenevents=${events}.`) : "";
      return zh
        ? ["transaction 的事件数与缓存设置", `${cap ? `每组事务最多容纳 ${cap}。` : value === 0 ? "未设单组事件数上限。" : "单组可纳入的事件数取决于 maxevents。"}${open}`, "确认单组事件数量和时间边界。"]
        : ["Transaction size and state", `${cap ? `Each transaction can contain up to ${cap}.` : value === 0 ? "No per-group event cap." : "The group size depends on maxevents."}${open}`, "Check the intended group size and time bounds."];
    }
    case "limit.subsearch": {
      const conflict = p.conflict?.toLocaleString("en-US");
      const ref = p.subsearchMaxout?.toLocaleString("en-US") ?? p.baseline?.toLocaleString("en-US");
      return zh
        ? ["子搜索结果可能被截断", `${cap ? `当前参考上限为 ${cap}。` : "子搜索有返回条数限制。"}${conflict ? `官方说明对 maxout 的取值有分歧：${ref ?? "参考值"} 与 ${conflict}。` : ""}`, "核对目标实例的 [subsearch] maxout。"]
        : ["Subsearch results may be truncated", `${cap ? `Reference cap: ${cap}.` : "The subsearch has a result limit."}${conflict ? ` Official maxout values conflict: ${ref ?? "reference"} vs ${conflict}.` : ""}`, "Check [subsearch] maxout on the target instance."];
    }
    case "limit.union":
      return zh
        ? ["union 非流式分支可能被截断", cap ? `非流式子搜索的 maxout 为 ${cap}。` : "非流式分支可能受到返回条数限制。", "核对各个分支的处理方式和预期行数。"]
        : ["Non-streaming union branch may be truncated", cap ? `The non-streaming subsearch has a maxout of ${cap}.` : "A non-streaming branch can have a result cap.", "Check branch types and expected row counts."];
    case "limit.makeresults":
    case "limit.search_bytes":
    case "limit.subsearch_depth": {
      const label = reason === "limit.makeresults" ? "makeresults" : reason === "limit.search_bytes"
        ? zh ? "搜索文本大小" : "Search size" : zh ? "子搜索嵌套深度" : "Subsearch depth";
      return zh
        ? [`${label} 超出实例限额`, cap ? `${request ? `本次需要 ${request}，` : ""}当前上限为 ${cap}。` : "所需资源超过当前配置。", "核对目标实例的配置和查询实际需要的资源。"]
        : [`${label} exceeds the configured limit`, cap ? `${request ? `Requested ${request}; the` : "The"} current limit is ${cap}.` : "Requested resources exceed the current configuration.", "Check the effective configuration and the requested resources."];
    }
    default:
      return zh
        ? [`${cmd} 受限额约束`, cap ? `本次操作的上限为 ${cap}。` : "操作结果可能受当前实例的限额影响。", "核对命令选项和目标实例的配置。"]
        : [`${cmd} is bounded`, cap ? `The current limit is ${cap}.` : "Instance limits may affect this operation.", "Review the command options and effective settings."];
  }
}
