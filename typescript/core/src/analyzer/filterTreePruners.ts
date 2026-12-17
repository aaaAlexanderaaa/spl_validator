// Role: Project row-pruning commands that are not Boolean expressions.
import { orderingSlots } from "./lineageExtractors.js";
import type { Command } from "../ast.js";
import type { FilterStageSummary, FilterNode } from "./filterTreeTypes.js";

export function buildRowPrunerStage(stageIndex: number, cmd: Command, source: string): FilterStageSummary {
  const cname = cmd.name.toLowerCase() as "regex" | "dedup" | "head" | "tail";
  const id = `f${stageIndex}-n1`;

  if (cname === "regex") {
    const isNeg = cmd.options.operator === "!=";
    const field = String(cmd.options.field ?? "_raw");
    const pattern = cmd.args[0];
    const value = pattern ? source.slice(pattern.start.offset, pattern.end.offset) : "";
    const body = field + (isNeg ? "!=" : "=") + value;
    const root: FilterNode = {
      id,
      kind: "predicate",
      operator: isNeg ? "!=" : "=",
      field, value,
      labelZh: isNeg ? `正则排除：${body}` : `正则匹配保留：${body}`,
      labelEn: isNeg ? `Regex exclude: ${body}` : `Regex match keep: ${body}`,
      excludedZh: isNeg ? `命中正则 ${body} 的事件会被过滤掉` : `未命中正则 ${body} 的事件会被过滤掉`,
      excludedEn: isNeg ? `Drops events matching regex ${body}` : `Drops events not matching regex ${body}`,
      start: cmd.start,
      end: cmd.end,
    };
    return {
      stageIndex,
      command: cmd.name,
      mode: "regex",
      precedenceNoteZh: "正则过滤命令（直接按正则表达式保留或剔除事件）",
      precedenceNoteEn: "Regex row filter (retains or drops events matching the pattern)",
      conditionCount: 1,
      fieldsReferenced: [field],
      keepSummaryZh: root.labelZh,
      keepSummaryEn: root.labelEn,
      dropSummaryZh: root.excludedZh,
      dropSummaryEn: root.excludedEn,
      root,
      start: cmd.start,
      end: cmd.end,
    };
  }

  if (cname === "dedup") {
    const { keys, count, reads } = orderingSlots(cmd);
    const body = keys.join(", ");
    const limit = count ?? "1";
    const root: FilterNode = {
      id,
      kind: "raw",
      value: body,
      labelZh: `按 ${body || "字段"} 去重，每组最多保留 ${limit} 条`,
      labelEn: `Deduplicate by ${body || "fields"}, keeping up to ${limit} per group`,
      excludedZh: `同一 ${body || "分组"} 超过 ${limit} 条的重复事件会被丢弃`,
      excludedEn: `Drops duplicates beyond ${limit} for the same ${body || "group"}`,
      start: cmd.start,
      end: cmd.end,
    };
    return {
      stageIndex,
      command: cmd.name,
      mode: "dedup",
      precedenceNoteZh: "去重裁剪阶段（建议先 sort 确定保留顺序）",
      precedenceNoteEn: "Deduplication pruning stage",
      conditionCount: 1,
      fieldsReferenced: reads,
      keepSummaryZh: root.labelZh,
      keepSummaryEn: root.labelEn,
      dropSummaryZh: root.excludedZh,
      dropSummaryEn: root.excludedEn,
      root,
      start: cmd.start,
      end: cmd.end,
    };
  }

  const count = String(cmd.options["limit"] ?? cmd.args[0]?.value ?? "10");
  const isHead = cname === "head";
  const root: FilterNode = {
    id,
    kind: "raw",
    value: count,
    labelZh: isHead ? `仅保留前 ${count} 条事件` : `仅保留最后 ${count} 条事件`,
    labelEn: isHead ? `Keep first ${count} events` : `Keep last ${count} events`,
    excludedZh: isHead ? `第 ${count} 条之后的所有事件会被截断` : `倒数 ${count} 条之前的事件会被截断`,
    excludedEn: isHead ? `Truncates all events after the first ${count}` : `Truncates all events before the last ${count}`,
    start: cmd.start,
    end: cmd.end,
  };
  return {
    stageIndex,
    command: cmd.name,
    mode: cname,
    precedenceNoteZh: "行数截断阶段",
    precedenceNoteEn: "Row count truncation stage",
    conditionCount: 1,
    fieldsReferenced: [],
    keepSummaryZh: root.labelZh,
    keepSummaryEn: root.labelEn,
    dropSummaryZh: root.excludedZh,
    dropSummaryEn: root.excludedEn,
    root,
    start: cmd.start,
    end: cmd.end,
  };
}
