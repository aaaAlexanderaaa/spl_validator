// Role: Render shared BEST, semantic and optimizer facts without deriving facts from either language.
import type { DiagnosticParams } from "../models/result.js";

export type Copy = readonly [title: string, problem: string, suggestion: string];

export function advice(reason: string, p: DiagnosticParams, zh: boolean): Copy | undefined {
  const { command: cmd = (zh ? "该命令" : "This command"), field = (zh ? "此字段" : "this field"), target, fields = [] } = p;
  const by = fields.join(", ") || (zh ? "所列字段" : "the grouping keys");
  const stage = p.filterStageIndex == null ? (zh ? "下游" : "a later stage") : zh ? `第 ${p.filterStageIndex + 1} 段` : `stage ${p.filterStageIndex + 1}`;
  switch (reason) {
    case "search.plainText":
      return zh
        ? ["起始搜索未指定 index", "查询可能扫描当前角色的多个默认索引。", "若已知目标索引，请在起始搜索中明确指定。"]
        : ["No explicit index", "The base search may scan multiple default indexes.", "Name the target indexes if known."];
    case "search.wildcardIndex":
      return zh
        ? ["index=* 可能扩大扫描范围", "通配符会把不相关的索引也纳入检索范围。", "若只需要部分索引，请列出它们的名称。"]
        : ["Broad index scope", "index=* may include irrelevant indexes.", "Specify the required indexes when possible."];
    case "search.sourcetype":
      return zh
        ? ["起始搜索未限定 sourcetype", "目标索引可能还包含其他来源类型的事件。", "如果只需要特定来源类型，可在搜索中指定 sourcetype。"]
        : ["Consider specifying sourcetype", "The selected indexes may include other event types.", "Specify sourcetype if only some types are relevant."];
    case "search.leadingWildcard":
      return zh
        ? ["检索词以通配符开头", `${target ?? "前置通配符"} 缺少可用于索引查找的固定前缀，可能扩大扫描范围。`, "核实匹配要求后，考虑精确词项、固定前缀或更小的检索范围。"]
        : ["Leading wildcard", `${target ?? "This term"} has no fixed prefix and may broaden the scan.`, "Consider an exact term, a fixed prefix or a narrower search scope if equivalent."];
    case "stats.indexed":
      return zh
        ? ["可以评估 tstats 计数", "搜索与分组只涉及索引元数据，可能无需读取原始事件。", "对照相同时间范围、权限和空值处理，确认 tstats 与现有统计结果一致。"]
        : ["Evaluate a tstats count", "The filters and grouping use only indexed metadata.", "Compare the results with the same time range, permissions and null handling before switching."];
    case "dedup.order":
      return zh
        ? ["dedup 依赖输入顺序", "保留哪些重复事件取决于它们的顺序。", "若要稳定保留特定事件，请明确排序规则。"]
        : ["dedup depends on input order", "The ordering determines which duplicate events are kept.", "Specify ordering if the choice matters."];
    case "dedup.remove":
      return zh
        ? ["dedup 移除重复事件", "同组事件不会全部保留。", "核对分组字段和需要保留的条数。"]
        : ["dedup removes duplicate events", "A group can lose rows.", "Check the keys and the number of rows to retain."];
    case "join.inner":
      return zh
        ? ["内连接会移除未匹配的主行", `${p.explicit ? "指定的" : "默认的"} type=inner 只保留与右侧匹配的主搜索行。`, "如果需要保留未匹配的主行，请评估 type=left。"]
        : ["Inner join drops unmatched rows", `${p.explicit ? "Explicit" : "Default"} type=inner keeps only matched left rows.`, "Consider type=left if unmatched rows are required."];
    case "join.cost":
      return zh
        ? ["join 需要处理右侧关系表", "连接大数据集可能增加内存占用。", "保留匹配键和所需列；仅在语义相同时考虑 lookup。"]
        : ["join must process the right relation", "A large relation can increase memory use.", "Keep the keys and needed columns; consider lookup only if equivalent."];
    case "join.projection":
      return zh
        ? ["核对 join 右表的输出列", "右侧关系表未明确投影，可能带回不需要的列。投影列不会限制行数。", "使用 fields 或 table 保留连接键和需要的右表列。"]
        : ["Review the join's right-hand columns", "The right relation does not explicitly select its columns. Projection does not limit rows.", "Use fields or table to retain the join keys and the required columns."];
    case "subsearch.projection":
      return zh
        ? ["核对子搜索的输出列", "子搜索可能返回下游不需要的列。投影列不会限制行数。", "保留匹配键和实际使用的列，并核对下游需要的结果形状。"]
        : ["Review subsearch output", "The subsearch may return unused columns. Projection does not limit rows.", "Retain required keys and columns and check the expected result shape."];
    case "transaction.state":
      return zh
        ? ["transaction 需要缓存未完成的事务", p.bounded ? "即使设有边界，同时打开的事务仍可能占用较多内存。" : "未显式设置 maxspan、maxpause 或 maxevents，事务可能占用较多内存。", "按业务边界设置时间和事件数量；只有在简单分组足够时才考虑 stats。"]
        : ["transaction buffers open groups", p.bounded ? "Concurrent open transactions can consume memory even with bounds." : "No explicit maxspan, maxpause or maxevents was supplied.", "Set appropriate bounds. Consider stats only when simple grouping is sufficient."];
    case "transaction.orphans":
      return zh
        ? ["未成组的事件可能被排除", "不符合事务条件的事件可能无法出现在结果里。", "如果需要未成组事件，请检查 keeporphans 设置。"]
        : ["Unmatched events can be excluded", "Events outside a transaction may not appear in the result.", "Check keeporphans if those events are needed."];
    case "stats.multiple":
      return zh
        ? ["多次 stats 可能重复汇总", "后一次聚合的输入已经是汇总结果。", "只有在分组和统计含义不变时才合并聚合。"]
        : ["Repeated stats stages", "The last aggregation processes earlier summary results.", "Combine aggregations only if grouping and statistical meaning are unchanged."];
    case "sort.beforeHead":
      return zh
        ? ["sort 后紧接 head", "排序处理的行数可能多于实际需要。", "若只取前几行，可核对默认上限后为 sort 显式指定所需行数。"]
        : ["sort is followed by head", "More rows may be sorted than needed.", "For a top-N result, check the default cap and consider an explicit sort count."];
    case "sort.unlimited":
      return zh
        ? ["sort 0 要求全量排序", "不限制返回条数可能增加内存和网络开销。", "若只需要前几行，请明确指定数量。"]
        : ["sort 0 requests all rows", "Full sorting may increase memory and network costs.", "Specify the count if only the first few rows are needed."];
    case "projection.wildcard":
      return zh
        ? [`${cmd} * 未缩小字段范围`, "传输或显示所有字段可能增加开销。", "如果只使用部分列，请明确列出字段名。"]
        : [`${cmd} * selects every field`, "Transferring all fields can add overhead.", "List only the required columns when known."];
    case "eval.merge":
      return zh
        ? [`连续 ${p.count ?? "多"} 段 eval 可合并书写`, "相邻赋值可以按原顺序放在同一段，便于阅读。", "检查注释和宏边界，用逗号分隔各个赋值。"]
        : [`Combine ${p.count ?? "adjacent"} eval stages`, "Keeping the assignments in order in one stage may improve readability.", "Review comments and macro boundaries, then separate assignments with commas."];
    case "extraction.early":
    case "mvexpand.early":
      return zh
        ? [`${cmd} 早于独立过滤条件`, `${stage}的过滤不读取这里写入的字段；先处理随后会被排除的行可能增加开销。`, "确认两种顺序的结果一致后，可将该过滤条件放到此命令之前。"]
        : [`${cmd} precedes an independent filter`, `The filter in ${stage} does not read these outputs, so work may be wasted on discarded rows.`, "Consider moving that filter earlier after checking equivalence."];
    case "spath.cost":
      return zh
        ? ["spath 逐条解析结构化数据", "逐条读取 JSON 或 XML 可能占用较多计算资源。", "若只需特定路径，请指定 path 和 output。"]
        : ["spath parses structured data", "Parsing JSON or XML for every event can be costly.", "Specify path and output when only particular values are needed."];
    case "group.excludes":
      return zh
        ? [`${cmd} BY 缺少分组值时可能丢组`, `分组字段 ${by} 缺失或为空时，事件可能不参与聚合结果。`, "若要统计缺失值，先明确如何给它们分组。"]
        : [`${cmd} BY can omit missing groups`, `Events missing a grouping value in ${by} may be excluded from the aggregate.`, "Decide how to group missing values before aggregating."];
    case "group.enrich":
      return zh
        ? [`${cmd} BY 可能无法补充统计值`, `分组字段 ${by} 缺失时，事件仍保留，但可能不参与分组或未获得统计值。`, "检查缺少分组值的事件是否需要单独处理。"]
        : [`${cmd} BY may leave a statistic unset`, `Events missing a grouping value in ${by} are retained but may not contribute to a group or receive its statistic.`, "Check whether events without a group need separate handling."];
    case "events.filter":
      return zh
        ? [`${cmd} 会筛除事件`, "不符合保留条件的事件不会传递到下一段。", "核对筛选条件是否符合预期。"]
        : [`${cmd} filters events`, "Events outside the selected set are removed.", "Review the retention criteria."];
    case "lookup.match":
      return zh
        ? ["lookup 依赖匹配列", "输入列缺失时，可能无法补充查找结果。", "核对输入列与查找表的匹配键。"]
        : ["lookup needs matching keys", "Missing inputs may prevent a match.", "Check the input columns against the lookup keys."];
    case "map.cost":
      return zh
        ? ["map 可能重复运行搜索", "输入行数增加会放大搜索负担。", "核对需要处理的行数和 maxsearches。"]
        : ["map may run multiple searches", "More input rows can increase the workload.", "Review the intended row count and maxsearches."];
    case "rank.missing":
      return zh
        ? [`${cmd} 只统计存在的值`, "目标列为空的事件可能不会参与排名。", "若空值也应参与统计，请先明确它的类别。"]
        : [`${cmd} counts present values`, "Events missing the target may be omitted.", "Choose a category for missing values when they should count."];
    case "where.literalWildcard":
      return zh
        ? ["where IN 中的 * 按字面比较", "这里的 IN 不会像 search IN 那样展开通配符。", "若要匹配模式，请考虑使用 like；若星号就是字面值可保留。"]
        : ["where IN compares a literal *", "Unlike search IN, where IN does not expand wildcards.", "Use like for pattern matching, or keep the asterisk if it is literal."];
    case "mv.internalField":
      return zh
        ? [`${cmd} 不适用于内部字段 ${field}`, "该命令的目标应是普通事件字段。", "如需处理该值，先将它复制到普通字段。"]
        : [`${cmd} does not apply to internal field ${field}`, "The target must be an ordinary event field.", "Copy the value into a separate field first."];
    case "streamstats.timeOrder":
      return zh
        ? ["streamstats 时间窗口需要按时间排序", `当前主排序列为 ${field}，不能保证事件按时间排列。`, "核对时间窗口方向和输入的 _time 顺序。"]
        : ["streamstats time_window requires time order", `The primary sort key ${field} does not establish chronological order.`, "Check the intended window direction and _time ordering."];
    default: return undefined;
  }
}
